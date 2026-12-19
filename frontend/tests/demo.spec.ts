import { test, expect } from "@playwright/test";
test.beforeEach(async ({ request }) => {
  expect((await request.post("/api/demo/reset")).ok()).toBeTruthy();
});
test.afterEach(async ({ request }) => {
  await request.post("/api/demo/reset");
});
test("driver, closure, alternative, check-in and rewards", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("/");
  await expect(page.getByText("Severe congestion in Sitabuldi")).toBeVisible();
  await expect(page.locator(".option")).toHaveCount(3);
  await page.waitForTimeout(650);
  await page.screenshot({ path: info.outputPath("driver.png") });
  await page.getByRole("button", { name: "Sitabuldi Main Road" }).click();
  await page.getByPlaceholder("Search Nagpur destinations").fill("Sitabuldi");
  await page.locator(".searchRow").first().click();
  await page.getByRole("button", { name: "Recommended", exact: true }).click();
  await page.getByTitle("Details for Variety Square Parking").click();
  await expect(page.getByText("Why recommended?")).toBeVisible();
  await page.getByLabel("Close", { exact: true }).click();
  await page.getByRole("button", { name: "Navigate & hold" }).click();
  await page.getByText("Simulate parking closure").click();
  await expect(page.getByText("Parking closed")).toBeVisible();
  await page.getByText("Switch to", { exact: false }).first().click();
  await expect(page.getByText("Parking closed")).toHaveCount(0);
  await page.getByText("Check in · demo").click();
  await expect(page.getByText("Walk to destination")).toBeVisible();
  await page.getByText("Return to vehicle").click();
  await page.getByText("Check out", { exact: true }).click();
  await expect(page.getByText("Navigate & hold")).toBeVisible();
  await page.getByTitle("Driver profile").click();
  await expect(
    page.getByRole("heading", { name: /Green points/ }),
  ).toContainText(/[1-9]/);
  expect(errors).toEqual([]);
});
test("judge playback, report, city and operator", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByText("Run Judge Demo").click();
  await expect(page.getByText("Trip outcomes")).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  await page.screenshot({ path: info.outputPath("simulator.png") });
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByLabel("Simulation time").press("End");
  const download = page.waitForEvent("download");
  await page.getByText("Export JSON").click();
  expect((await download).suggestedFilename()).toContain("2027");
  await page.getByText("City admin", { exact: true }).first().click();
  await expect(page.getByText("Network activity")).toBeVisible();
  await page.getByText("Operator", { exact: true }).first().click();
  await page.getByRole("button", { name: "Entry", exact: true }).click();
  await expect(
    page.getByText("37 of 60 occupied", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Exit", exact: true }).click();
  await expect(
    page.getByText("36 of 60 occupied", { exact: false }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
test("phone, offline, denied GPS and no external requests", async ({
  page,
}, info) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("data:"))
      external.push(r.url());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition: (_: any, fail: () => void) => fail() },
    }),
  );
  await page.goto("/");
  await page.locator(".mode").click();
  await page.getByText("Offline demo", { exact: true }).click();
  await expect(page.getByText("Navigate & hold")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("mobile.png") });
  await page.getByTitle("Use GPS location").click();
  await expect(page.getByRole("status")).toContainText("Location unavailable");
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
  expect(external).toEqual([]);
});
