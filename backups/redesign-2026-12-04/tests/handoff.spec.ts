import { test, expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { parseChatCards, parseEnquiryDraft } from "../src/lib/chat";

/**
 * Stage 3D, Phase 1: talking to a person, structured choices, and linking a
 * submitted enquiry to its conversation. The AI is mocked at /api/chat; leads
 * go through the real routes to the FAKE backend only.
 */

const FAKE_BACKEND = "http://127.0.0.1:8799";
const PROMISES = /will contact you|be in touch|will follow up|get back to you|will reply|has been (told|notified)\b/i;

type Received = { key: string | null; body: Record<string, unknown> };
async function receivedFor(request: APIRequestContext, email: string): Promise<Received[]> {
  const all = (await (await request.get(`${FAKE_BACKEND}/__leads`)).json()) as Received[];
  return all.filter((r) => r.body.email === email);
}
const uniqueEmail = (info: TestInfo, tag: string) =>
  `${tag}-${info.project.name}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@example.com`;

const listing = (id: string, slug: string, title: string, transaction_type: string | null = "sale") => ({
  id, slug, title, location: "Son Vida, Mallorca", transaction_type, price: 4850000, currency: "EUR",
  price_period: null, bedrooms: 4, bathrooms: 5, area: 420, area_unit: "sqm", availability: "For sale",
  demo_listing: true, image: null,
});
const SOL = listing("NOVA-005", "the-sol-house", "The Sol House");
const LUZ = listing("NOVA-007", "casa-da-luz", "Casa da Luz");

const empty = { conversationId: "conv-1", properties: [], comparison: null, enquiry: null };

async function openPanel(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Ask Nova/ }).click();
  return page.getByRole("dialog", { name: "Ask Nova" });
}
async function say(page: Page, text: string) {
  const input = page.getByLabel("Message Nova");
  await input.fill(text);
  await input.press("Enter");
}
/** Answers /api/chat with each reply in turn, recording what was sent. */
async function mockChat(page: Page, replies: Record<string, unknown>[]) {
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/chat", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { ...empty, reply: "Sure.", ...(replies[sent.length - 1] ?? {}) } });
  });
  return sent;
}
async function complete(page: Page, email: string, name = "Priya Shah") {
  const panel = page.getByRole("dialog", { name: "Ask Nova" });
  const form = panel.getByRole("region", { name: "Talk to a person" });
  await form.getByLabel("Full name").fill(name);
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Buying or renting").selectOption("rent");
  await form.getByLabel("Timeline").selectOption("Within 3 months");
  await form.getByRole("button", { name: "Review details" }).click();
  return panel.getByRole("region", { name: "Check your request" });
}

test.describe("Phase 1: talk to a person", () => {
  test("works with no AI and no message: consent, save, and honest wording", async ({ page, request }, info) => {
    await page.route("**/api/chat", (route) => route.abort());
    const panel = await openPanel(page);
    await panel.getByRole("button", { name: "Talk to a person" }).click();
    const form = panel.getByRole("region", { name: "Talk to a person" });
    await expect(form.getByLabel("Full name")).toBeFocused();
    await expect(form).toContainText("nobody is on call");
    await expect(form.getByLabel("Phone")).not.toHaveAttribute("required", "");
    await expect(form.getByLabel("Budget")).toHaveCount(0); // only when already given
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/screens/handoff-form-${info.project.name}.png` });

    // Nothing is chosen for the visitor.
    await form.getByRole("button", { name: "Review details" }).click();
    await expect(form.getByLabel("Timeline")).toHaveAccessibleDescription("Please choose a timeline.");
    await expect(form.getByLabel("Buying or renting")).toHaveAccessibleDescription("Please choose one.");

    const email = uniqueEmail(info, "person");
    await form.getByLabel("Your question").fill("Schools nearby?");
    const review = await complete(page, email);
    await expect(review).toContainText("Renting");
    await expect(review).toContainText("A general question");
    await expect(review).toContainText("Schools nearby?");
    const consent = review.getByRole("checkbox");
    await expect(consent).not.toBeChecked();
    await review.getByRole("button", { name: "Submit enquiry" }).click({ force: true });
    expect(await receivedFor(request, email)).toHaveLength(0);
    await consent.check();
    await review.getByRole("button", { name: "Submit enquiry" }).click();

    const done = panel.getByRole("region", { name: "Request received" });
    await expect(done.getByRole("status")).toContainText("received and saved. Nobody has been notified");
    await expect(panel).not.toContainText(/(?<!Nobody )has been notified|will contact you|be in touch|will follow up/i);
    const [lead] = await receivedFor(request, email);
    expect(lead.body).toEqual({
      source: "handoff", full_name: "Priya Shah", email, intent: "rent",
      purchase_timeline: "Within 3 months", conversion_summary: "Schools nearby?", consent: true,
      consent_version: "2026-12-01",
    });
    await page.screenshot({ path: `test-results/screens/handoff-done-${info.project.name}.png` });
  });

  test("the conversation the enquiry started is continued; contact details never reach the chat", async ({ page }, info) => {
    const sent = await mockChat(page, []);
    const panel = await openPanel(page);
    await panel.getByRole("button", { name: "Talk to a person" }).click();
    const email = uniqueEmail(info, "link");
    const review = await complete(page, email);
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Submit enquiry" }).click();
    await expect(panel.getByRole("region", { name: "Request received" })).toBeVisible();
    await say(page, "Did it go through?");
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ message: "Did it go through?", conversationId: "conv-from-enquiry" });
    expect(JSON.stringify(sent)).not.toContain(email);

    // Start over leaves that conversation behind.
    await panel.getByRole("button", { name: "Start over" }).click();
    await say(page, "Hello again");
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual({ message: "Hello again" });
  });

  test("a save that finishes after Start over does not link to the new conversation", async ({ page }, info) => {
    const sent = await mockChat(page, []);
    const panel = await openPanel(page);
    await panel.getByRole("button", { name: "Talk to a person" }).click();
    const review = await complete(page, uniqueEmail(info, "late"), "Slow Sender");
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Submit enquiry" }).click();
    await panel.getByRole("button", { name: "Start over" }).click();
    await page.waitForTimeout(2200);
    await say(page, "Fresh start");
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toEqual({ message: "Fresh start" });
  });

  test("the one listing being discussed is chosen; with several, the visitor chooses", async ({ page, request }, info) => {
    await mockChat(page, [
      { reply: "The Sol House and Casa da Luz.", properties: parseChatCards([SOL, LUZ]) },
      { reply: "Casa da Luz is in Son Vida.", properties: parseChatCards([LUZ]) },
    ]);
    const panel = await openPanel(page);
    await say(page, "Show me two");
    await expect(panel.getByRole("article")).toHaveCount(2);
    await panel.getByRole("button", { name: "Talk to a person" }).click();
    const form = panel.getByRole("region", { name: "Talk to a person" });
    const about = form.getByLabel("About", { exact: true });
    await expect(about).toHaveValue("");
    await expect(about).toBeFocused();
    await expect(about.locator("option")).toHaveText(["A general question", "The Sol House", "Casa da Luz"]);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(panel.getByText("Request to talk to a person cancelled. Nothing was saved.")).toBeFocused();

    await say(page, "More about Casa da Luz");
    await expect(panel.getByRole("article")).toHaveCount(3);
    await panel.getByRole("button", { name: "Talk to a person" }).click();
    await expect(about).toHaveValue("NOVA-007");
    const email = uniqueEmail(info, "about");
    const review = await complete(page, email);
    await expect(review).toContainText("Casa da Luz");
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Submit enquiry" }).click();
    await expect(panel.getByRole("region", { name: "Request received" })).toContainText("about Casa da Luz");
    const [lead] = await receivedFor(request, email);
    expect(lead.body).toMatchObject({ source: "handoff", property_id: "NOVA-007", conversation_id: "conv-1" });
  });

  test("a second press returns to the open form instead of adding another", async ({ page }) => {
    const panel = await openPanel(page);
    const button = panel.getByRole("button", { name: "Talk to a person" });
    await button.click();
    await panel.getByLabel("Full name").fill("Priya");
    await button.click();
    await expect(panel.getByRole("region", { name: "Talk to a person" })).toHaveCount(1);
    await expect(panel.getByLabel("Full name")).toBeFocused();
    await expect(panel.getByLabel("Full name")).toHaveValue("Priya");
  });

  test("Nova's handoff form shows what was said and leaves the rest to the visitor", async ({ page }) => {
    await mockChat(page, [{
      reply: "Please complete the form below.",
      enquiry: parseEnquiryDraft({
        kind: "handoff", property: SOL,
        fields: { budget: "€5 million", intent: "buy", full_name: "Ignored Person" },
      }),
    }]);
    const panel = await openPanel(page);
    await say(page, "Can I speak with a property consultant?");
    const form = panel.getByRole("region", { name: "Talk to a person" });
    await expect(form.getByLabel("About", { exact: true })).toHaveValue("NOVA-005");
    await expect(form.getByLabel("Budget")).toHaveValue("€5 million");
    await expect(form.getByLabel("Buying or renting")).toHaveValue("buy");
    await expect(form.getByLabel("Full name")).toHaveValue("");
    await expect(form).not.toContainText(PROMISES);
  });

  test("is always within reach: while Nova writes, after a failure, and on every screen", async ({ page }, info) => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/api/chat", async (route) => {
      await held;
      await route.fulfill({ status: 502, json: { error: "failed" } });
    });
    const panel = await openPanel(page);
    const button = panel.getByRole("button", { name: "Talk to a person" });
    await expect(button).toBeInViewport();
    await say(page, "Hello");
    await expect(button).toBeInViewport();
    release();
    await expect(panel.getByRole("alert")).toBeVisible();
    await button.click();
    await expect(panel.getByRole("region", { name: "Talk to a person" })).toBeVisible();
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(32);
    const log = panel.locator(".overflow-y-auto").first();
    expect(await log.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/screens/handoff-failed-${info.project.name}.png` });
  });
});

test.describe("Phase 1: structured choices on the website form", () => {
  test("phone is optional and the choices are sent as chosen", async ({ page, request }, info) => {
    await page.goto("/#enquiry");
    await page.waitForLoadState("networkidle");
    const form = page.locator("#enquiry form");
    await form.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    const email = uniqueEmail(info, "choices");
    await form.getByLabel("Your name").fill("Alex Morgan");
    await form.getByLabel("Email address").fill(email);
    await form.getByLabel("Buying or renting").selectOption("buy");
    await form.getByLabel("Timeline").selectOption("More than a year");
    await form.getByRole("checkbox").check();
    await page.locator("#enquiry").screenshot({ path: `test-results/screens/enquiry-choices-${info.project.name}.png` });
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.getByText(/received and saved/)).toBeVisible();
    const [lead] = await receivedFor(request, email);
    expect(lead.body).toMatchObject({ source: "website", intent: "buy", purchase_timeline: "More than a year" });
    expect(lead.body).not.toHaveProperty("phone");
    expect(lead.body).not.toHaveProperty("conversation_id");
  });

  test("choices are kept after a failed save", async ({ page }, info) => {
    await page.goto("/#enquiry");
    await page.waitForLoadState("networkidle");
    const form = page.locator("#enquiry form");
    await form.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    await form.getByLabel("Your name").fill("Fail Case");
    await form.getByLabel("Email address").fill(uniqueEmail(info, "keepchoice"));
    await form.getByLabel("Buying or renting").selectOption("rent");
    await form.getByLabel("Timeline").selectOption("Just exploring");
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.locator("#enquiry").getByRole("alert")).toBeVisible();
    await expect(form.getByLabel("Buying or renting")).toHaveValue("rent");
    await expect(form.getByLabel("Timeline")).toHaveValue("Just exploring");
  });
});
