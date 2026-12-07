import { test, expect, type Page } from "@playwright/test";

function collectConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

/** Scroll through the page in steps so every scroll-triggered reveal plays. */
async function scrollThrough(page: Page) {
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.floor((page.viewportSize()?.height ?? 800) * 0.6);
  for (let y = 0; y <= total; y += step) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(2200);
}

test.describe("Milestone 2: featured, story, discovery", () => {
  test("all three demonstration properties render with sample prices", async ({ page }) => {
    await page.goto("/");
    const section = page.locator("#properties");
    await expect(section.getByRole("heading", { level: 2, name: "Extraordinary by nature." })).toBeAttached();

    const cards = section.getByRole("article");
    await expect(cards).toHaveCount(3);
    for (const name of ["The Sol House", "The Belgravia Residence", "Casa da Luz"]) {
      await expect(section.getByRole("heading", { level: 3, name })).toBeAttached();
    }
    await expect(section.getByText("Sample price", { exact: true })).toHaveCount(3);
    await expect(section.getByText("Demonstration listings · Prices are samples")).toBeAttached();
  });

  test("scroll reveals complete and every image loads", async ({ page }, info) => {
    const errors = collectConsoleErrors(page);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await scrollThrough(page);

    // Every animated element ends fully visible.
    const hidden = await page.$$eval("[data-animate], [data-reveal]", (els) =>
      els
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .filter((el) => {
          const cs = getComputedStyle(el);
          return cs.visibility === "hidden" || Number(cs.opacity) < 0.99;
        }).length,
    );
    expect(hidden).toBe(0);

    // Every visible image has decoded.
    const broken = await page.$$eval("img", (imgs) =>
      imgs
        .filter((img) => img.offsetParent !== null && getComputedStyle(img).opacity !== "0")
        .filter((img) => !(img.complete && img.naturalWidth > 0))
        .map((img) => img.getAttribute("src")),
    );
    expect(broken).toEqual([]);

    // Full-page capture: grow the viewport rather than stitching (see hero.spec.ts).
    const vp = page.viewportSize()!;
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp.width, height });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `test-results/screens/page-${info.project.name}.png` });
    await page.setViewportSize(vp);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test("discovery: hovering and focusing a category changes the photograph", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "hover interaction is desktop only");
    await page.goto("/");
    const section = page.locator("#discover");
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1800);

    const caption = section.locator("#discovery-caption");
    await expect(caption).toContainText("A slower rhythm");

    await section.getByRole("link", { name: /City residences/ }).hover();
    await expect(caption).toContainText("Grand façades");

    // Keyboard focus drives it too.
    await section.getByRole("link", { name: /Country retreats/ }).focus();
    await expect(caption).toContainText("Stone, garden");
    await page.waitForTimeout(1300);
    await section.screenshot({ path: "test-results/screens/discovery-country-desktop.png" });
  });

  test("discovery on small screens shows one image panel per category", async ({ page }, info) => {
    test.skip(info.project.name === "desktop", "small screens only");
    await page.goto("/");
    const section = page.locator("#discover");
    for (const title of ["Coastal escapes", "City residences", "Country retreats"]) {
      await expect(section.getByRole("link", { name: new RegExp(title) }).first()).toBeVisible();
    }
  });

  test("reduced motion: sections are visible without scrolling animation", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const hidden = await page.$$eval("[data-animate], [data-reveal]", (els) =>
      els.filter((el) => {
        const cs = getComputedStyle(el);
        return cs.visibility === "hidden" || cs.opacity !== "1";
      }).length,
    );
    expect(hidden).toBe(0);
  });

  test("not-yet-revealed sections stay in the accessibility tree", async ({ page }) => {
    await page.goto("/");
    // Nothing below the fold has animated yet, but headings must be reachable.
    for (const name of ["Extraordinary by nature.", "Not just a property. A feeling of belonging.", "Where do you feel at home?"]) {
      await expect(page.getByRole("heading", { level: 2, name })).toBeAttached();
    }
  });
});
