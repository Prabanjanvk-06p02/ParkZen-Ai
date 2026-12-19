import { test, expect } from "@playwright/test";
import lots from "../../data/parking_hubs.json" with { type: "json" };
import city from "../../data/nagpur.json" with { type: "json" };
const station = { name: "Station test pin", point: [21.1521, 79.0876] };
for (const verified of [false, true]) {
  test(
    "production nearby listings with verified inventory " + verified,
    async ({ page }) => {
      test.setTimeout(35000);
      await page.addInitScript(() => {
        sessionStorage.pfToken = "test";
        localStorage.setItem(
          "parkflow-preferences",
          JSON.stringify({
            state: { mode: "live", vehicle: "bike" },
            version: 0,
          }),
        );
      });
      await page.route("**/api/health", (r) =>
        r.fulfill({ json: { ok: true, demo: false } }),
      );
      await page.route("**/api/weather", (r) =>
        r.fulfill({ json: { temp: 26, rain: false } }),
      );
      await page.route("**/api/city?*", (r) =>
        r.fulfill({
          json: {
            places: [station],
            mapped: city.parking,
            zones: [],
            rules: [],
            settings: {},
            hubs: verified
              ? [
                  {
                    ...lots[0],
                    point: station.point,
                    verified: true,
                    available: 3,
                    price: 55,
                  },
                ]
              : [],
          },
        }),
      );
      await page.route("**/api/routes/compare", (r) =>
        r.fulfill({ json: { options: [], limit: 800, direct: null } }),
      );
      await page.goto("/");
      await page.getByRole("button", { name: "Sitabuldi Main Road" }).click();
      await page
        .getByPlaceholder("Search Nagpur destinations")
        .fill(station.name);
      await page
        .locator(".searchRow")
        .filter({ hasText: station.name })
        .first()
        .click();
      const rows = page.locator(".nearRow");
      if (verified) {
        await expect(rows.first()).toContainText("3 free");
        await expect(rows.first()).toContainText("₹55/hr");
        await expect(page.locator(".previewNotice")).toHaveCount(0);
        return;
      }
      await expect(page.locator(".nearInfo")).toContainText("simulated");
      const lot = rows.filter({ hasText: "Station Link Parking" });
      await expect(lot).toContainText("₹30/hr");
      await lot.click();
      await expect(page.getByText(/Simulated bike parking/)).toBeVisible();
      await expect(page.getByText(/cannot be booked/)).toBeVisible();
      await page.getByLabel("Close", { exact: true }).click();
      await page.getByLabel("Car", { exact: true }).click();
      await page.getByRole("button", { name: "Homes", exact: true }).click();
      await expect(rows.first()).toContainText("Residential");
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByText("Hide demo").click();
      await page.getByRole("button", { name: "All", exact: true }).click();
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText("Price unknown");
      await page.getByText("Show demo").click();
      await expect(lot).toContainText("₹30/hr");
    },
  );
}
