import { test, expect, type APIRequestContext, type Page, type Route, type TestInfo } from "@playwright/test";
import { parseChatCards, parseEnquiryDraft } from "../src/lib/chat";

/**
 * Stage 3C: viewing requests in the chat. The AI is mocked at /api/chat (no
 * Groq calls); submissions go through the real /api/leads route to the FAKE
 * backend (playwright.config.ts), never the real one or the Google Sheet.
 */

const FAKE_BACKEND = "http://127.0.0.1:8799";

type Received = { key: string | null; body: Record<string, unknown> };
async function receivedFor(request: APIRequestContext, email: string): Promise<Received[]> {
  const all = (await (await request.get(`${FAKE_BACKEND}/__leads`)).json()) as Received[];
  return all.filter((r) => r.body.email === email);
}
const uniqueEmail = (info: TestInfo, tag: string) =>
  `${tag}-${info.project.name}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@example.com`;

// The Sol House, as the backend sends a card (backend/data/properties.json).
const SOL = {
  id: "NOVA-005", slug: "the-sol-house", title: "The Sol House", location: "Son Vida, Mallorca",
  transaction_type: "sale", price: 4850000, currency: "EUR", price_period: null, bedrooms: 4,
  bathrooms: 5, area: 420, area_unit: "sqm", availability: "For sale", demo_listing: true,
  image: { src: "/images/hero-sol-house.jpg", alt: "A villa.", width: 2800, height: 1867 },
};

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function openWith(page: Page, json: Record<string, unknown>) {
  await page.route("**/api/chat", (route: Route) =>
    route.fulfill({ json: { conversationId: "conv-1", properties: [], comparison: null, enquiry: null, ...json } }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: /Ask Nova/ }).click();
  const panel = page.getByRole("dialog", { name: "Ask Nova" });
  await panel.getByLabel("Message Nova").fill("Tell me about The Sol House");
  await panel.getByLabel("Message Nova").press("Enter");
  return panel;
}

/** Card → "Request a viewing" → the form, without any AI call. */
async function startFromCard(page: Page) {
  const panel = await openWith(page, { reply: "The Sol House is in Son Vida, Mallorca.", properties: parseChatCards([SOL]) });
  await panel.getByRole("button", { name: "Request a viewing" }).click();
  return panel;
}

async function fillDetails(page: Page, email: string, name = "Priya Shah") {
  const form = page.getByRole("dialog", { name: "Ask Nova" }).getByRole("region", { name: "Request a viewing" });
  await form.getByLabel("Full name").fill(name);
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Phone").fill("+44 20 7946 0000");
  await form.getByLabel("Preferred location").fill("Mallorca");
  await form.getByLabel("Budget").fill("€5 million");
  await form.getByLabel("Timeline").selectOption("3 to 6 months");
  await form.getByLabel("Preferred viewing date").fill(inDays(3));
  await form.getByLabel("Preferred viewing time").fill("14:30");
  await form.getByRole("button", { name: "Review details" }).click();
  return page.getByRole("region", { name: "Check your viewing request" });
}

test.describe("Stage 3C: viewing requests in the chat", () => {
  test("from a card: fill, review, consent and submit; the backend gets exactly that", async ({ page, request }, info) => {
    const panel = await startFromCard(page);
    const form = panel.getByRole("region", { name: "Request a viewing" });
    await expect(form).toBeVisible();
    await expect(form).toContainText("The Sol House");
    await expect(form.getByLabel("Full name")).toBeFocused();
    // Nothing is filled in on the visitor's behalf.
    await expect(form.getByLabel("Preferred location")).toHaveValue("");

    const email = uniqueEmail(info, "card");
    const review = await fillDetails(page, email);
    await expect(review).toContainText("Priya Shah");
    await expect(review).toContainText(email);
    await expect(review).toContainText("14:30");

    const consent = review.getByRole("checkbox", { name: /I agree that Nova Properties may store and use the information/ });
    const submit = review.getByRole("button", { name: "Submit enquiry" });
    await expect(consent).not.toBeChecked();
    await expect(submit).toHaveAttribute("aria-disabled", "true");

    // Without consent nothing is sent: the box is pointed out instead.
    await submit.click({ force: true }); // aria-disabled, but still reachable
    await expect(consent).toBeFocused();
    await expect(review.getByText("Please tick the box to agree before you submit.")).toBeVisible();
    expect(await receivedFor(request, email)).toHaveLength(0);

    await consent.check();
    await expect(submit).not.toHaveAttribute("aria-disabled", "true");
    await panel.locator("[id^=nova-msg-]").last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/screens/viewing-review-${info.project.name}.png` });
    await submit.click();

    const done = panel.getByRole("region", { name: "Request received" });
    await expect(done).toBeVisible();
    await expect(done.getByRole("status")).toContainText("has been received and saved. Your viewing isn’t booked.");
    await expect(done.getByRole("status")).toBeFocused();
    await expect(done).toContainText(/Reference NOVA-[A-F0-9]{8}/);
    await expect(panel).not.toContainText(/viewing (is|has been) (booked|confirmed)/i);

    const [lead] = await receivedFor(request, email);
    expect(lead.body).toEqual({
      source: "chat",
      property_id: "NOVA-005",
      full_name: "Priya Shah",
      email,
      phone: "+44 20 7946 0000",
      preferred_location: "Mallorca",
      budget: "€5 million",
      purchase_timeline: "3 to 6 months",
      intent: "buy",
      conversation_id: "conv-1",
      preferred_viewing_date: inDays(3),
      preferred_viewing_time: "14:30",
      consent: true,
      consent_version: "2026-12-01",
    });
    expect(lead.key).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    await page.screenshot({ path: `test-results/screens/viewing-received-${info.project.name}.png` });
  });

  test("Nova's prepared request keeps what was said, and leaves contact details and consent to the visitor", async ({ page }) => {
    const panel = await openWith(page, {
      reply: "Please complete the form below.",
      enquiry: parseEnquiryDraft({
        kind: "viewing",
        property: SOL,
        fields: {
          preferred_location: "Mallorca", budget: "€5 million", purchase_timeline: "3 to 6 months",
          preferred_viewing_date: inDays(4), full_name: "Not Used", email: "not@used.example",
        },
      }),
    });
    const form = panel.getByRole("region", { name: "Request a viewing" });
    await expect(form.getByLabel("Full name")).toHaveValue("");
    await expect(form.getByLabel("Email")).toHaveValue("");
    await expect(form.getByLabel("Timeline")).toHaveValue("3 to 6 months");
    await expect(form.getByLabel("Buying or renting")).toHaveValue("buy"); // the listing is for sale
    await form.getByLabel("Full name").fill("Priya Shah");
    await form.getByLabel("Email").fill("priya@example.com");
    await form.getByRole("button", { name: "Review details" }).click();

    const review = panel.getByRole("region", { name: "Check your viewing request" });
    await expect(review).toContainText("Buying");
    await expect(review).toContainText("Son Vida, Mallorca");
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Edit details" }).click();
    await expect(form.getByLabel("Email")).toHaveValue("priya@example.com");
    await form.getByLabel("Budget").fill("€4 million");
    await form.getByRole("button", { name: "Review details" }).click();
    await expect(review).toContainText("€4 million");
    await expect(review.getByRole("checkbox")).not.toBeChecked();
  });

  test("required details are checked before the review", async ({ page }) => {
    const panel = await startFromCard(page);
    const form = panel.getByRole("region", { name: "Request a viewing" });
    await form.getByLabel("Email").fill("priya@");
    await form.getByLabel("Phone").fill("123");
    await form.getByLabel("Preferred viewing date").fill(inDays(-3));
    await form.getByRole("button", { name: "Review details" }).click();
    await expect(form.getByLabel("Full name")).toBeFocused();
    await expect(form.getByLabel("Full name")).toHaveAccessibleDescription("Please tell us your name.");
    await expect(form.getByLabel("Email")).toHaveAccessibleDescription(/doesn’t look complete/);
    await expect(form.getByLabel("Phone")).toHaveAccessibleDescription(/check this phone number/);
    await expect(form.getByLabel("Budget")).toHaveAccessibleDescription("Please add your budget.");
    await expect(form.getByLabel("Preferred viewing date")).toHaveAccessibleDescription(/from today onwards/);
    await expect(panel.getByRole("region", { name: "Check your viewing request" })).toHaveCount(0);
  });

  test("cancel discards the request without sending anything", async ({ page, request }, info) => {
    await startFromCard(page);
    const email = uniqueEmail(info, "cancel");
    const review = await fillDetails(page, email);
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Cancel" }).click();
    const panel = page.getByRole("dialog", { name: "Ask Nova" });
    await expect(panel.getByText("Viewing request for The Sol House cancelled. Nothing was saved.")).toBeFocused();
    await expect(panel.getByRole("region", { name: /viewing request/i })).toHaveCount(0);
    expect(await receivedFor(request, email)).toHaveLength(0);
  });

  test("a failed save says nothing was saved, and a retry reuses the same key", async ({ page, request }, info) => {
    await startFromCard(page);
    const email = uniqueEmail(info, "fail");
    const review = await fillDetails(page, email, "Fail Case");
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Submit enquiry" }).click();
    const alert = review.getByRole("alert");
    await expect(alert).toContainText("couldn’t confirm that your request was saved");
    await expect(page.getByRole("region", { name: "Request received" })).toHaveCount(0);
    await review.getByRole("button", { name: "Try again" }).click();
    await expect(alert).toContainText("couldn’t confirm that your request was saved");
    const sent = await receivedFor(request, email);
    expect(sent).toHaveLength(2);
    expect(sent[0].key).toBe(sent[1].key);
  });

  test("after an unconfirmed attempt, neither a retry nor Cancel claims nothing was saved", async ({ page }, info) => {
    await startFromCard(page);
    const review = await fillDetails(page, uniqueEmail(info, "lost"), "Lost Reply");
    await review.getByRole("checkbox").check();
    await review.getByRole("button", { name: "Submit enquiry" }).click();
    const alert = review.getByRole("alert");
    await expect(alert).toContainText("couldn’t confirm that your request was saved");
    await review.getByRole("button", { name: "Try again" }).click();
    await expect(alert).toContainText("An earlier attempt may already have been saved");
    await expect(alert).not.toContainText(/nothing was saved/i);
    await review.getByRole("button", { name: "Cancel" }).click();
    const panel = page.getByRole("dialog", { name: "Ask Nova" });
    await expect(panel.getByText(/We couldn’t confirm whether it was saved/)).toBeVisible();
    await expect(panel.getByText(/Nothing was saved/)).toHaveCount(0);
  });

  test("clicking Submit again while sending does nothing", async ({ page, request }, info) => {
    await startFromCard(page);
    const email = uniqueEmail(info, "double");
    const review = await fillDetails(page, email, "Slow Sender");
    await review.getByRole("checkbox").check();
    const submit = review.getByRole("button", { name: "Submit enquiry" });
    await submit.dblclick();
    const sending = review.getByRole("button", { name: "Sending…" });
    await expect(sending).toHaveAttribute("aria-busy", "true");
    await sending.click({ force: true });
    await expect(page.getByRole("region", { name: "Request received" })).toBeVisible();
    expect(await receivedFor(request, email)).toHaveLength(1);
  });

  test("fits the panel on every screen, and Start over clears it", async ({ page }, info) => {
    const panel = await startFromCard(page);
    await fillDetails(page, uniqueEmail(info, "layout"));
    const answer = panel.locator("[id^=nova-msg-]").last();
    expect(await answer.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const log = panel.locator(".overflow-y-auto").first();
    expect(await log.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const submit = panel.getByRole("button", { name: "Submit enquiry" });
    const box = (await submit.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(36);

    // The cards above still work alongside the form.
    await expect(panel.getByRole("article", { name: "The Sol House" })).toBeVisible();
    await panel.getByRole("button", { name: "Start over" }).click();
    await expect(panel.getByRole("region", { name: /viewing request/i })).toHaveCount(0);
    await expect(panel.getByRole("article")).toHaveCount(0);
  });
});

test.describe("Stage 3C: the /api/leads route", () => {
  const valid = (email: string) => ({
    kind: "viewing", propertyId: "NOVA-005", fullName: "Route Test", email, phone: "+44 20 7946 0000",
    preferredLocation: "Mallorca", budget: "€5 million", purchaseTimeline: "3 to 6 months", intent: "buy",
    preferredViewingDate: "", preferredViewingTime: "", consent: true, consentVersion: "2026-12-01",
    idempotencyKey: "route-test-key-0001",
  });

  test("refuses anything without explicit consent or with bad details, before the backend", async ({ request }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough");
    const email = uniqueEmail(info, "route");
    const cases: Record<string, unknown>[] = [
      { ...valid(email), consent: false },
      { ...valid(email), consent: "true" },
      Object.fromEntries(Object.entries(valid(email)).filter(([k]) => k !== "consent")),
      { ...valid(email), propertyId: "The Sol House" },
      { ...valid(email), email: "nope" },
      { ...valid(email), budget: "" },
      { ...valid(email), purchaseTimeline: "6 months" },
      { ...valid(email), intent: "" },
      { ...valid(email), consentVersion: undefined },
      { ...valid(email), consentVersion: "latest" },
      { ...valid(email), kind: "call" },
      { ...valid(email), propertyId: "" },
      { ...valid(email), conversationId: "../x" },
      { ...valid(email), phone: "123" },
      { ...valid(email), kind: "handoff", message: "x".repeat(1001) },
      { ...valid(email), preferredLocation: "" },
      { ...valid(email), idempotencyKey: "x" },
      { ...valid(email), preferredViewingTime: "2pm" },
    ];
    for (const body of cases) {
      const res = await request.post("/api/leads", { data: body });
      expect(res.status(), JSON.stringify(body)).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid" });
    }
    const cross = await request.post("/api/leads", {
      data: valid(email),
      headers: { Origin: "https://elsewhere.example" },
    });
    expect(cross.status()).toBe(403);
    expect(await receivedFor(request, email)).toHaveLength(0);
  });

  test("a valid request is forwarded once per key", async ({ request }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough");
    const email = uniqueEmail(info, "routeok");
    const body = { ...valid(email), idempotencyKey: `route-${Date.now()}-abcdef` };
    const first = await (await request.post("/api/leads", { data: body })).json();
    const second = await (await request.post("/api/leads", { data: body })).json();
    expect(first).toMatchObject({ status: "received" });
    expect(second.reference).toBe(first.reference); // the backend's first answer, again
  });

  test("viewing drafts from the backend are checked", async ({}, info) => {
    test.skip(info.project.name !== "desktop", "no browser needed");
    expect(parseEnquiryDraft(null)).toBeNull();
    expect(parseEnquiryDraft({ kind: "viewing", property: { ...SOL, demo_listing: false }, fields: {} })).toBeNull();
    const draft = parseEnquiryDraft({
      kind: "viewing",
      property: SOL,
      fields: { full_name: "Priya", email: "p@example.com", budget: 42, purchase_timeline: "soon", intent: "buy", consent: true },
    })!;
    expect(draft.property!.id).toBe("NOVA-005");
    expect(draft.fields.fullName).toBe(""); // contact details never come from the AI
    expect(draft.fields.email).toBe("");
    expect(draft.fields.budget).toBe(""); // not text: left for the visitor
    expect(draft.fields.purchaseTimeline).toBe(""); // not one of the choices
    expect(draft.fields.intent).toBe("buy");
    expect(parseEnquiryDraft({ kind: "viewing", property: null, fields: {} })).toBeNull();
    expect(parseEnquiryDraft({ kind: "handoff", property: null, fields: {} })!.property).toBeNull();
    expect(parseEnquiryDraft({ kind: "other", property: SOL, fields: {} })).toBeNull();
    expect(draft.fields).not.toHaveProperty("consent");
  });
});
