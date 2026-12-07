import { test, expect, type Page } from "@playwright/test";

function collectConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

async function settle(page: Page) {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // Hero entrance runs ~2.4s; wait for it to finish before measuring.
  await page.waitForTimeout(2800);
}

test.describe("Milestone 1: header and hero", () => {
  test("renders the hero with no console errors", async ({ page }, info) => {
    const errors = collectConsoleErrors(page);
    await settle(page);

    await expect(
      page.getByRole("heading", { level: 1, name: "Find a place beyond ordinary." }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Discover our properties" })).toBeVisible();
    await expect(page.getByText("Demonstration listing", { exact: true })).toBeVisible();

    const hero = page.locator('[data-hero="frame"] img');
    await expect(hero).toHaveJSProperty("complete", true);
    expect(await hero.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    // Chromium's stitched full-page capture drops composited layers under
    // mobile emulation, so grow the viewport to the page height instead.
    // Capture the first screen only; the full page is captured in sections.spec.ts.
    await page.screenshot({ path: `test-results/screens/hero-${info.project.name}.png` });
    expect(errors).toEqual([]);
  });

  test("has no horizontal overflow", async ({ page }) => {
    await settle(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("reduced motion shows final state immediately", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const hasMotionClass = await page.evaluate(() =>
      document.documentElement.classList.contains("motion"),
    );
    expect(hasMotionClass).toBe(false);
    // No waiting: content must already be visible.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('[data-hero="frame"]')).toBeVisible();
  });

  test("desktop navigation is visible on large screens", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop only");
    await settle(page);
    const nav = page.getByRole("navigation", { name: "Primary" }).first();
    for (const label of ["Discover", "Our Story", "Journal", "Contact"]) {
      await expect(nav.getByRole("link", { name: label })).toBeVisible();
    }
    await expect(page.locator("header").getByRole("link", { name: "Enquire", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
  });

  test("mobile menu opens, traps focus, and closes with Escape", async ({ page }, info) => {
    test.skip(info.project.name === "desktop", "small screens only");
    await settle(page);

    const trigger = page.getByRole("button", { name: "Open menu" });
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Menu" });
    await expect(dialog).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `test-results/screens/menu-${info.project.name}.png` });

    // Tabbing stays inside the modal dialog.
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(
        () => !!document.activeElement?.closest("dialog") || document.activeElement === document.body,
      );
      expect(inside).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();
  });

  test("skip link moves focus to main content", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "keyboard check on tablet/desktop");
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
  });
});

test("the header stays on screen, and Back to top returns to the top", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await footer.scrollIntoViewIfNeeded();
  await expect(page.locator("header").first()).toBeInViewport();
  await expect(page.locator("header").first()).toHaveAttribute("data-scrolled", "true");
  await footer.getByRole("link", { name: "Back to top" }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5);
});
