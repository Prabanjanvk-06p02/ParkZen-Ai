import { test, expect, type Page } from "@playwright/test";
test.use({ serviceWorkers: "block" });
test("keyless walkthrough on every page, active overlays and two clean resets", async ({
  page,
  context,
  request,
  baseURL,
}, info) => {
  const errors: string[] = [];
  const monitor = (tab: Page) => {
    tab.on("pageerror", (error) => errors.push(error.message));
    tab.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    tab.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.status() + " " + r.url());
    });
  };
  monitor(page);
  context.on("page", monitor);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      ["http:", "https:"].includes(url.protocol) &&
      url.origin !== new URL(baseURL!).origin
    ) {
      errors.push("Unexpected network dependency " + url.hostname);
      return route.abort();
    }
    return route.continue();
  });
  expect((await request.post("/api/demo/reset")).ok()).toBeTruthy();
  await page.goto("/");
  const driver = page.getByRole("button", { name: "Navigate & hold" });
  let first = "";
  for (let i = 0; i < 2; i++) {
    await expect(page.locator(".option").first()).toContainText("24 free");
    await driver.click();
    await expect(page.getByText("Check in · demo")).toBeVisible();
    const other = await context.newPage();
    await other.goto("/admin");
    for (const layer of [
      "Routes",
      "Movements",
      "Demand",
      "Congestion",
      "Parking",
      "Utilisation",
    ]) {
      await other.getByLabel("Network layer").selectOption(layer);
      await expect(other.getByText("Network activity")).toBeVisible();
    }
    if (!i)
      await other.screenshot({
        path: info.outputPath("admin.png"),
        fullPage: true,
      });
    await other.getByText("Operator", { exact: true }).first().click();
    await expect(
      other.getByRole("heading", { name: "Parking operations" }),
    ).toBeVisible();
    await expect(other.getByRole("button", { name: /held/ })).toBeVisible();
    await expect(other.getByLabel("Free space forecast")).toContainText(
      "23 free",
    );
    await expect(
      other.getByText("36 of 60 occupied", { exact: false }),
    ).toBeVisible();
    if (!i)
      await other.screenshot({
        path: info.outputPath("operator.png"),
        fullPage: true,
      });
    if (!i) {
      await other.setViewportSize({ width: 390, height: 844 });
      expect(
        await other.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
      await other.setViewportSize({ width: 1440, height: 900 });
    }
    await other.getByText("Impact simulator", { exact: true }).first().click();
    const pending = other.waitForResponse((r) =>
      r.url().endsWith("/simulation/start"),
    );
    await other.getByText("Run Judge Demo").click();
    const result = await (await pending).json();
    const paired = JSON.stringify([
      result.summary,
      result.traditional,
      result.parkflow,
    ]);
    if (i) expect(paired === first).toBeTruthy();
    first = paired;
    await expect(
      other.getByRole("button", { name: "Pause", exact: true }),
    ).toBeVisible();
    await page.getByTitle("Driver profile").click();
    await page.getByText("Reset Demo").click();
    await page.getByText("Confirm reset of shared demo data").click();
    await expect(driver).toBeVisible();
    await expect(
      other.getByRole("button", { name: "Start", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    expect(
      (await (await request.get("/api/profile")).json()).history,
    ).toHaveLength(0);
    expect(await (await request.get("/api/simulation/metrics")).json()).toEqual(
      {},
    );
    await other.close();
  }
  await page.getByRole("button", { name: "Sitabuldi Main Road" }).click();
  await page
    .getByPlaceholder("Search Nagpur destinations")
    .fill("Gayatri Nagar");
  await page.locator(".searchRow").first().click();
  await page.getByRole("button", { name: "Homes", exact: true }).click();
  await expect(page.locator(".nearRow").first()).toContainText("Residential", {
    timeout: 12000,
  });
  await page.locator(".mode").click();
  await page.getByRole("button", { name: "Live", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "ParkZen AI · Live" }),
  ).toBeVisible();
  await page.getByText("Return to demo").click();
  await expect(driver).toBeVisible();
  expect(errors).toEqual([]);
});
test("operator facility registration and editing, unknown route recovery", async ({
  page,
  request,
}) => {
  await request.post("/api/demo/reset");
  await page.goto("/operator");
  await page.getByText("Register facility").click();
  for (const name of ["name", "area", "address"])
    await page.locator('input[name="' + name + '"]').fill("QA Test");
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByLabel("Facility name")).toHaveValue("QA Test");
  await page.getByLabel("Facility name").fill("Edited lot");
  await page.getByText("Save facility").click();
  await expect(page.getByRole("heading", { name: "Edited lot" })).toBeVisible();
  await page.goto("/missing");
  await page.getByText("Return to driver map").click();
  await expect(page.locator(".option").first()).toBeVisible();
  await request.post("/api/demo/reset");
});
