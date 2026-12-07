import { test, expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";

// The site under test sends leads to the fake backend (playwright.config.ts),
// never the real one: these tests read back what it received.
const FAKE_BACKEND = "http://127.0.0.1:8799";

type Received = { key: string | null; body: Record<string, unknown> };

async function receivedFor(request: APIRequestContext, email: string): Promise<Received[]> {
  const all = (await (await request.get(`${FAKE_BACKEND}/__leads`)).json()) as Received[];
  return all.filter((r) => r.body.email === email);
}

/** An address unique to this test run, so parallel tests don't mix up leads. */
const uniqueEmail = (info: TestInfo, tag: string) =>
  `${tag}-${info.project.name}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@example.com`;

async function gotoForm(page: Page) {
  await page.goto("/#enquiry");
  await page.waitForLoadState("networkidle");
  const form = page.locator("#enquiry form");
  await form.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500); // let the section reveal finish
  return form;
}

async function fillValid(page: Page, email: string, name = "Alex Morgan") {
  const form = page.locator("#enquiry form");
  await form.getByLabel("Your name").fill(name);
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Phone number").fill("+44 20 7946 0000");
  await form.getByLabel("I’m interested in").selectOption("coastal");
  await form.getByLabel("Your message").fill("Somewhere quiet by the sea.");
  await form.getByRole("checkbox", { name: /I agree that Nova Properties may store/ }).check();
  return form;
}

test.describe("Milestone 3: enquiry form", () => {
  test("submitting empty shows accessible errors and focuses the first field", async ({ page }) => {
    const form = await gotoForm(page);
    await form.getByRole("button", { name: "Begin the conversation" }).click();

    const name = form.getByLabel("Your name");
    const email = form.getByLabel("Email address");
    await expect(name).toBeFocused();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(name).toHaveAccessibleDescription("Please tell us your name.");
    await expect(email).toHaveAccessibleDescription(/Please add your email address/);
    await expect(form.getByLabel("Phone number")).not.toHaveAttribute("aria-invalid", "true"); // optional
    await expect(form.getByRole("checkbox")).toHaveAccessibleDescription(/Please tick the box/);
  });

  test("validates on blur, and clears the error as soon as it is fixed", async ({ page }) => {
    const form = await gotoForm(page);
    const email = form.getByLabel("Email address");

    await email.fill("someone@");
    await email.blur();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByText(/doesn’t look complete/)).toBeVisible();

    await email.fill("someone@example.com");
    await expect(email).not.toHaveAttribute("aria-invalid", "true");
    await expect(form.getByText(/doesn’t look complete/)).toHaveCount(0);

    const phone = form.getByLabel("Phone number");
    await phone.fill("call me");
    await phone.blur();
    await expect(phone).toHaveAccessibleDescription(/check this phone number/);
  });

  test("a valid enquiry is saved through the lead service and acknowledged honestly", async ({ page, request }, info) => {
    await gotoForm(page);
    const email = uniqueEmail(info, "web");
    const form = await fillValid(page, email);
    await expect(form.getByRole("checkbox")).toBeChecked();
    await form.getByRole("button", { name: "Begin the conversation" }).click();

    const confirmation = page.getByRole("heading", { name: "Thank you, Alex." });
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toBeFocused();
    await expect(page.getByText(/enquiry has been received and saved/)).toBeVisible();
    await expect(page.getByText(/Reference NOVA-[A-F0-9]{8}/)).toBeVisible();
    // The old "checked, then discarded" message is gone.
    await expect(page.getByText(/discarded|hasn’t been sent or stored/)).toHaveCount(0);
    await page.locator("#enquiry").screenshot({ path: `test-results/screens/enquiry-success-${info.project.name}.png` });

    const [lead] = await receivedFor(request, email);
    expect(lead.body).toMatchObject({
      source: "website",
      full_name: "Alex Morgan",
      phone: "+44 20 7946 0000",
      property_interest: "Coastal escapes",
      conversion_summary: "Somewhere quiet by the sea.",
      consent: true,
    });
    expect(lead.body.property_id).toBeUndefined();
    expect(lead.key).toMatch(/^[A-Za-z0-9-]{8,64}$/);

    await page.getByRole("button", { name: "Start a new enquiry" }).click();
    await expect(page.locator("#enquiry").getByLabel("Your name")).toHaveValue("");
    await expect(page.locator("#enquiry").getByRole("checkbox")).not.toBeChecked();
  });

  test("a listing choice is sent as its catalogue id", async ({ page, request }, info) => {
    await gotoForm(page);
    const email = uniqueEmail(info, "listing");
    const form = await fillValid(page, email);
    await form.getByLabel("I’m interested in").selectOption("casa-da-luz");
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.getByRole("heading", { name: "Thank you, Alex." })).toBeVisible();
    const [lead] = await receivedFor(request, email);
    expect(lead.body).toMatchObject({ property_id: "NOVA-007", property_interest: "Casa da Luz" });
  });

  test("without ticking consent, nothing is sent", async ({ page, request }, info) => {
    await gotoForm(page);
    const email = uniqueEmail(info, "noconsent");
    const form = await fillValid(page, email);
    const consent = form.getByRole("checkbox");
    await consent.uncheck();
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(consent).toBeFocused();
    await expect(consent).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(500);
    expect(await receivedFor(request, email)).toHaveLength(0);
  });

  test("consent is not ticked by default", async ({ page }) => {
    const form = await gotoForm(page);
    await expect(form.getByRole("checkbox", { name: /I agree that Nova Properties may store/ })).not.toBeChecked();
  });

  test("a failed save is reported, never shown as success, and the details are kept", async ({ page, request }, info) => {
    await gotoForm(page);
    const email = uniqueEmail(info, "fail");
    const form = await fillValid(page, email, "Fail Case");
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    const alert = page.locator("#enquiry").getByRole("alert");
    await expect(alert).toContainText("couldn’t confirm that your enquiry was saved");
    await expect(alert).toBeFocused();
    await expect(page.getByRole("heading", { name: /Thank you/ })).toHaveCount(0);
    await expect(form.getByLabel("Your name")).toHaveValue("Fail Case");
    await expect(form.getByLabel("I’m interested in")).toHaveValue("coastal");

    // Trying again sends the same enquiry id, so it can never be saved twice.
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect.poll(async () => (await receivedFor(request, email)).length).toBe(2);
    const [first, second] = await receivedFor(request, email);
    expect(second.key).toBe(first.key);
  });

  test("storage that isn't ready is reported as nothing saved", async ({ page }, info) => {
    await gotoForm(page);
    const form = await fillValid(page, uniqueEmail(info, "down"), "Down Case");
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.locator("#enquiry").getByRole("alert")).toContainText("nothing was saved");
  });

  test("after an unconfirmed attempt, it never claims nothing was saved", async ({ page, request }, info) => {
    await gotoForm(page);
    const email = uniqueEmail(info, "lost");
    const form = await fillValid(page, email, "Lost Reply");
    const send = form.getByRole("button", { name: "Begin the conversation" });
    const alert = page.locator("#enquiry").getByRole("alert");
    await send.click();
    await expect(alert).toContainText("couldn’t confirm that your enquiry was saved");
    await send.click(); // the fake backend now reports storage unavailable
    await expect(alert).toContainText("An earlier attempt may already have been saved");
    await expect(alert).not.toContainText(/nothing was saved/i);
    expect(await receivedFor(request, email)).toHaveLength(2);
  });

  test("losing the connection keeps the page and the details, and can be retried", async ({ page, request }, info) => {
    await gotoForm(page);
    const email = uniqueEmail(info, "offline");
    const form = await fillValid(page, email);
    const block = (route: import("@playwright/test").Route) =>
      route.request().method() === "POST" ? route.abort() : route.continue();
    await page.route("**/*", block);
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    const alert = page.locator("#enquiry").getByRole("alert");
    await expect(alert).toContainText("couldn’t confirm that your enquiry was saved");
    await expect(alert).toBeFocused();
    await expect(form.getByLabel("Email address")).toHaveValue(email);
    await expect(form.getByLabel("I’m interested in")).toHaveValue("coastal");
    await expect(form.getByLabel("Your message")).toHaveValue("Somewhere quiet by the sea.");

    await page.unroute("**/*", block);
    await form.getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.getByRole("heading", { name: "Thank you, Alex." })).toBeVisible();
    expect(await receivedFor(request, email)).toHaveLength(1);
  });

  test("without JavaScript, a complete enquiry with consent is still saved", async ({ browser, request }, info) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const email = uniqueEmail(info, "nojs");
    await page.goto("/");
    await fillValid(page, email);
    await page.locator("#enquiry").getByRole("button", { name: "Begin the conversation" }).click();
    await expect(page.getByRole("heading", { name: "Thank you, Alex." })).toBeVisible();
    const [lead] = await receivedFor(request, email);
    expect(lead.body.consent).toBe(true);
    await context.close();
  });

  test("a second click while sending does not send it twice", async ({ page, request }, info) => {
    await gotoForm(page);
    const email = uniqueEmail(info, "double");
    const form = await fillValid(page, email, "Slow Sender");
    const button = form.getByRole("button", { name: "Begin the conversation" });
    await button.click();
    await expect(form.getByRole("button", { name: "Sending your enquiry…" })).toBeDisabled();
    await form.getByRole("button", { name: "Sending your enquiry…" }).click({ force: true }).catch(() => {});
    await expect(page.getByRole("heading", { name: "Thank you, Slow." })).toBeVisible();
    expect(await receivedFor(request, email)).toHaveLength(1);
  });

  test("choosing a property card pre-selects it in the form", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /Casa da Luz/ }).click();
    await expect(page.locator("#interest")).toHaveValue("casa-da-luz");
  });

  test("the listings offered come from the catalogue", async ({ page }) => {
    await gotoForm(page);
    const options = page.locator('#interest optgroup[label="A demonstration listing"] option');
    await expect(options).toHaveText(["The Sol House", "The Belgravia Residence", "Casa da Luz"]);
    expect(await options.evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value))).toEqual([
      "the-sol-house", "the-belgravia-residence", "casa-da-luz",
    ]);
  });

  test("without JavaScript, the server still validates", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    await page.locator("#enquiry").getByRole("button", { name: "Begin the conversation" }).click();
    await page.waitForLoadState("networkidle");
    await expect(page.locator("#name-error")).toHaveText("Please tell us your name.");
    await expect(page.locator("#consent-error")).toHaveText(/Please tick the box/);
    await context.close();
  });

  test("footer shows navigation, contact and the demonstration notice", async ({ page }, info) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await footer.scrollIntoViewIfNeeded();
    await expect(footer.getByRole("link", { name: "Our story" })).toBeVisible();
    await expect(footer.getByRole("link", { name: "hello@novaproperties.example" })).toBeVisible();
    await expect(footer.getByText(/all\s+properties and prices are fictional/)).toBeVisible();
    await expect(footer.getByRole("link", { name: "Back to top" })).toBeVisible();
    await footer.screenshot({ path: `test-results/screens/footer-${info.project.name}.png` });
  });
});
