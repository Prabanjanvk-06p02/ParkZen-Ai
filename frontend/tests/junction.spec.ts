import { expect, test } from "@playwright/test";
test("synchronized Junction playback, scenario controls and export", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/simulator");
  const time = page.getByLabel("Simulation time");
  await expect(time).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".traffic-scene canvas")).toHaveCount(4);
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath("preview.png") });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Run Judge Demo").click();
  await expect(button("Pause")).toBeEnabled({ timeout: 12000 });
  await page.getByLabel("Playback speed").selectOption("1");
  const frames = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let n = 0;
        const start = performance.now();
        function tick(now: number) {
          n++;
          if (now - start >= 1500) resolve((1000 * n) / (now - start));
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
  );
  console.log("100-driver browser animation callbacks/sec", frames.toFixed(1));
  await button("Pause").click();
  const value = await time.inputValue();
  await page.waitForTimeout(180);
  expect(await time.inputValue()).toBe(value);
  await button("Zoom both maps in").click();
  await button("Reset both maps").click();
  await time.fill("7.5");
  await page.waitForTimeout(220);
  await page.screenshot({
    path: info.outputPath("junction.png"),
    fullPage: true,
  });
  await time.press("End");
  await expect(page.locator(".race-clock")).toContainText("Complete");
  await page.screenshot({ path: info.outputPath("final.png") });
  const final = await page.locator(".race-table tbody").innerText();
  await button("Replay").click();
  await page.getByLabel("Playback speed").selectOption("10");
  await time.press("End");
  expect(await page.locator(".race-table tbody").innerText()).toBe(final);
  async function rerun(action: () => Promise<unknown>) {
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/simulation/start"),
    );
    await action();
    const r = await response;
    expect(r.ok()).toBeTruthy();
    await expect(button("Pause")).toBeEnabled({ timeout: 10000 });
    return await r.json();
  }
  const download = page.waitForEvent("download");
  await button("Export JSON").click();
  const stream = await (await download).createReadStream();
  let body = "";
  for await (const chunk of stream) body += chunk.toString();
  const exported = JSON.parse(body);
  for (const s of ["traditional", "parkflow"]) {
    expect(exported[s]).toHaveLength(100);
    expect(exported.final[s].Completed).toBe(exported.summary[s].completed);
    expect(exported.final[s]["Zone entries"]).toBe(
      exported.summary[s].zone_entries,
    );
  }
  await button("Presentation view").click();
  await time.fill("7");
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator(".traffic-scene").first()).toBeInViewport({
      ratio: 0.99,
    });
    await expect(page.locator(".traffic-scene").last()).toBeInViewport({
      ratio: 0.99,
    });
    await page.waitForTimeout(220);
    await page.screenshot({
      path: info.outputPath("present" + width + ".png"),
    });
  }
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  const closed = await rerun(() => button("Close P1").click());
  expect(closed.config.closure).toBeTruthy();
  await time.fill("5");
  await expect(page.locator(".race-note")).toContainText("closed");
  expect(
    (
      await rerun(() =>
        page.getByLabel("Traffic", { exact: true }).selectOption("2"),
      )
    ).config.traffic,
  ).toBe(2);
  expect(
    (
      await rerun(() =>
        page.getByLabel("Capacity", { exact: true }).selectOption("0.5"),
      )
    ).config.capacity,
  ).toBe(0.5);
  const rain = await rerun(() => button("Heavy rain").click());
  expect(rain.walk_limit).toBe(250);
  await time.press("End");
  await expect(page.locator(".parkflow .race-stats strong").nth(2)).toHaveText(
    String(rain.summary.parkflow.completed),
  );
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    if (width === 390)
      await page.screenshot({
        path: info.outputPath("mobile.png"),
        fullPage: true,
      });
  }
  expect(errors).toEqual([]);
});
