import { test, expect } from "@playwright/test";
test("map layout, sheet controls, contrast mode and reduced motion", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".option").first()).toBeVisible();
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [1024, 768],
    [768, 1024],
    [430, 932],
    [390, 844],
    [360, 740],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    const box = await page.locator(".cta .primary").boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(
      await page
        .locator(".walkFlow")
        .evaluate((el) => getComputedStyle(el).animationName),
    ).toBe("none");
    const pin = await page.locator(".destPin").boundingBox();
    const tag = await page.locator(".featured").first().boundingBox();
    expect(
      tag!.x + tag!.width <= pin!.x || tag!.y >= pin!.y + pin!.height,
    ).toBeTruthy();
    await page.screenshot({ path: info.outputPath("screen" + width + ".png") });
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const name of ["walk", "drive"])
    expect(
      await page
        .locator("." + name + "Flow")
        .evaluate((el) => getComputedStyle(el).animationName),
    ).toBe(name);
  const grip = page.getByLabel("Toggle trip panel");
  await grip.click();
  await expect(page.locator(".sheet")).toHaveClass(/expanded/);
  await expect(page.locator(".option").first()).toBeVisible();
  await grip.click();
  await expect(page.locator(".sheet")).toHaveClass(/collapsed/);
  await grip.click();
  await expect(page.locator(".sheet")).toHaveClass(/middle/);
  await page.getByTitle("Toggle theme").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Two-wheeler" }).click();
  await expect(
    page.getByRole("button", { name: "Two-wheeler" }),
  ).toHaveAttribute("aria-pressed", "true");
});
test("HTML fallback cannot impersonate a working API", async ({ page }) => {
  const sockets: string[] = [];
  page.on("websocket", (socket) => sockets.push(socket.url()));
  await page.route("**/api/health", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html>ParkZen</html>" }),
  );
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("VITE_API_URL");
  expect(sockets).toHaveLength(0);
  await page.unroute("**/api/health");
  await page.getByRole("button", { name: "Reconnect" }).click();
  await expect(page.locator(".destinationField")).toBeVisible();
  await expect.poll(() => sockets.length).toBeGreaterThan(0);
});
test("service error recovery", async ({ page }) => {
  await page.route("**/api/health", (r) => r.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Connection lost");
  await page.unroute("**/api/health");
  await page.getByRole("button", { name: "Reconnect" }).click();
  await expect(page.locator(".destinationField")).toBeVisible();
});
