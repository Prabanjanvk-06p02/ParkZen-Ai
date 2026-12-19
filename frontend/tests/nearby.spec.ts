import { test, expect } from "@playwright/test";
test("residential listings near a chosen area and mapped city directory", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Sitabuldi Main Road" }).click();
  await page
    .getByPlaceholder("Search Nagpur destinations")
    .fill("Gayatri Nagar");
  await page.locator(".searchRow").first().click();
  await page.getByRole("button", { name: "Homes", exact: true }).click();
  await expect(page.locator(".nearRow").first()).toContainText("Residential", {
    timeout: 12000,
  });
  await page.locator(".nearRow").first().click();
  await expect(page.getByText("Free spaces", { exact: false })).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByLabel("Search radius").selectOption("50000");
  await page.getByRole("button", { name: "Mapped", exact: true }).click();
  await expect(page.locator(".nearRow")).toHaveCount(40);
  await page.locator(".nearRow").first().click();
  await expect(page.getByText(/Free slots unknown/)).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByLabel("Search radius").selectOption("600");
  await page.screenshot({ path: info.outputPath("nearby.png") });
  expect(errors).toEqual([]);
});
test("satellite imagery loads and returns to local map", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByTitle("Map layers").click();
  await page.getByLabel("Satellite").click();
  await expect(
    page.locator('img.leaflet-tile-loaded[src*="World_Imagery"]').first(),
  ).toBeVisible({ timeout: 18000 });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: info.outputPath("satellite.png") });
  await page.getByTitle("Map layers").click();
  await page.getByLabel("Schematic").click();
  await expect(page.locator("canvas.leaflet-tile").first()).toBeAttached();
});
