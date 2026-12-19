import { test, expect } from "@playwright/test";
test.beforeEach(async ({ request }) => {
  expect((await request.post("/api/demo/reset")).ok()).toBeTruthy();
});
test.afterEach(async ({ request }) => {
  await request.post("/api/demo/reset");
});
test("operator changes reach another browser tab over WebSocket", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const row = page.locator(".option").first();
  await expect(row).toContainText("24 free");
  const other = await context.newPage();
  await other.goto("/operator");
  await other.getByRole("button", { name: "Entry", exact: true }).click();
  await expect(row).toContainText("23 free");
  await other.getByRole("button", { name: "Exit", exact: true }).click();
  await expect(row).toContainText("24 free");
  await other.close();
});
test("weather can eliminate all parking, then direct route remains usable", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".weather").click();
  await page.getByLabel("Heavy rainfall").check();
  await page.getByLabel("Close", { exact: true }).click();
  await expect(
    page.getByText("No open parking", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start navigation" }).click();
  await expect(page.getByText("Drive to Sitabuldi Main Road")).toBeVisible();
  await page.getByText("End navigation").click();
  await expect(
    page.getByRole("button", { name: "Start navigation" }),
  ).toBeVisible();
});
test("admin adjustments and reset restore the original demo", async ({
  page,
}) => {
  await page.goto("/admin");
  await page
    .getByRole("button", { name: "Sitabuldi", exact: true })
    .first()
    .click();
  await page.getByLabel("Index (0–100)").fill("15");
  await page.getByText("Save changes").click();
  await page.getByText("Driver map").click();
  await expect(page.getByText("Low congestion in Sitabuldi")).toBeVisible();
  await page.getByTitle("Driver profile").click();
  await page.getByText("Reset Demo").click();
  await page.getByText("Confirm reset of shared demo data").click();
  await expect(page.getByText("Severe congestion in Sitabuldi")).toBeVisible();
});
