import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "frontend/tests",
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: process.env.PARKFLOW_URL || "http://127.0.0.1:5177",
    channel: process.env.PARKFLOW_BROWSER || "msedge",
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
  reporter: "list",
});
