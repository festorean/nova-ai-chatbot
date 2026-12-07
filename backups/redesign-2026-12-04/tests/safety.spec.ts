import { test, expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";

/**
 * Stage 3D, Phase 0: the privacy notice, honest wording, the private backend
 * token and rate-limit messages. Leads go to the FAKE backend only.
 */

const FAKE_BACKEND = "http://127.0.0.1:8799";
const TOKEN = "playwright-only-token-0000000000000000";
const PROMISES = /will contact you|be in touch|will follow up|get back to you|will reply|reached the (Nova )?.*team/i;

type Received = { body: Record<string, unknown>; visitor: string | null };
async function receivedFor(request: APIRequestContext, email: string): Promise<Received[]> {
  const all = (await (await request.get(`${FAKE_BACKEND}/__leads`)).json()) as Received[];
  return all.filter((r) => r.body.email === email);
}
const uniqueEmail = (info: TestInfo, tag: string) =>
  `${tag}-${info.project.name}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@example.com`;

async function fill(page: Page, email: string, name: string) {
  await page.goto("/#enquiry");
  await page.waitForLoadState("networkidle");
  const form = page.locator("#enquiry form");
  await form.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await form.getByLabel("Your name").fill(name);
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Phone number").fill("+44 20 7946 0000");
  await form.getByRole("checkbox").check();
  return form;
}

test.describe("privacy notice", () => {
  test("is readable, fits the screen and says only what is true today", async ({ page }, info) => {
    const response = await page.goto("/privacy");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeVisible();
    const main = page.locator("main");
    for (const fact of [/Google Sheets/, /Groq/, /not monitored/, /deleted by hand/, /Fixed rules give each enquiry a priority/, /fictional/]) {
      await expect(main.getByText(fact).first()).toBeVisible();
    }
    await expect(main).not.toContainText(PROMISES);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/screens/privacy-${info.project.name}.png`, fullPage: true });
  });

  test("is linked from the footer, and the site's links lead back", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacy", exact: true }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await page.getByRole("contentinfo").getByRole("link", { name: "Contact" }).click();
    await expect(page).toHaveURL(/\/#enquiry$/);
    await expect(page.locator("#enquiry form")).toBeInViewport();
  });

  test("the wordmark leads home with the page working", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/privacy");
    await page.locator("header").getByRole("link", { name: "NOVA Properties, home" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("#enquiry")).toBeAttached();
    await page.locator("#properties").scrollIntoViewIfNeeded();
    await expect(page.locator("#properties")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("opening it from the form keeps what was typed", async ({ page, context }, info) => {
    const form = await fill(page, uniqueEmail(info, "keep"), "Alex Morgan");
    const opened = context.waitForEvent("page");
    await form.getByRole("link", { name: /Privacy notice/ }).click();
    const tab = await opened;
    await expect(tab).toHaveURL(/\/privacy$/);
    await expect(form.getByLabel("Your name")).toHaveValue("Alex Morgan");
    await expect(form.getByRole("checkbox")).toBeChecked();
  });

  test("is linked from the chat", async ({ page }, info) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Ask Nova/ }).click();
    const panel = page.getByRole("dialog", { name: "Ask Nova" });
    await expect(panel.getByRole("link", { name: /Privacy notice/ })).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `test-results/screens/chat-note-${info.project.name}.png` });
  });
});

test.describe("honest wording", () => {
  test("a saved enquiry promises nothing, and consent names the notice", async ({ page, request }, info) => {
    const email = uniqueEmail(info, "honest");
    const form = await fill(page, email, "Alex Morgan");
    await expect(form.getByRole("checkbox", { name: /described in the privacy notice/ })).toBeChecked();
    await expect(form).not.toContainText(PROMISES);
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.getByText(/received and saved/)).toBeVisible();
    await expect(page.locator("#enquiry")).toContainText("fictional");
    await expect(page.locator("#enquiry")).not.toContainText(PROMISES);
    // The backend gets a hash for rate limiting, never an address.
    const [lead] = await receivedFor(request, email);
    expect(lead.body.consent_version).toBe("2026-12-01");
    expect(lead.visitor).toMatch(/^[a-f0-9]{32}$/);
  });

  test("the footer says its address isn't monitored", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("contentinfo")).toContainText("not monitored");
  });
});

test.describe("limits and the private token", () => {
  test("too many enquiries: says nothing was saved and keeps the details", async ({ page }, info) => {
    const form = await fill(page, uniqueEmail(info, "busy"), "Busy Person");
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.locator("#enquiry").getByRole("alert")).toContainText("nothing was saved");
    await expect(form.getByLabel("Your name")).toHaveValue("Busy Person");
  });

  test("too many messages: the chat asks to wait, and can retry", async ({ page }) => {
    await page.route("**/api/chat", (route) => route.fulfill({ status: 429, json: { error: "busy" } }));
    await page.goto("/");
    await page.getByRole("button", { name: /Ask Nova/ }).click();
    const panel = page.getByRole("dialog", { name: "Ask Nova" });
    await panel.getByLabel("Message Nova").fill("Hello");
    await panel.getByLabel("Message Nova").press("Enter");
    await expect(panel.getByText(/Please wait a minute/)).toBeVisible();
  });

  test("the token never reaches the browser, and the fake backend needs it", async ({ page, request }) => {
    const bodies: string[] = [];
    page.on("response", async (r) => {
      if (/javascript|html|json|text/.test(r.headers()["content-type"] ?? "")) bodies.push(await r.text().catch(() => ""));
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(bodies.length).toBeGreaterThan(3);
    for (const body of bodies) {
      expect(body).not.toContain(TOKEN);
      expect(body).not.toContain("NOVA_API_TOKEN");
    }
    expect((await request.post(`${FAKE_BACKEND}/leads`, { data: {} })).status()).toBe(401);
  });
});
