import { expect, test } from "@playwright/test";

const demoSaveKey = "my-farm.demo.save.v1";

test("a browser without WebGL 2 gets a plain answer before the game downloads", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  const gameDownloads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("my_farm_wasm")) {
      gameDownloads.push(request.url());
    }
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "This game needs 3D graphics" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export evidence" })).toHaveCount(0);
  expect(gameDownloads).toEqual([]);
});

test("a failed game download offers a reload and keeps the evidence tools closed", async ({ page }) => {
  await page.route(/my_farm_wasm_bg\.wasm/, (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "The Farm did not load" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload Farm" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export evidence" })).toBeHidden();
  await page.getByText("Report this problem").click();
  await expect(page.getByRole("button", { name: "Export evidence" })).toBeVisible();
});

test("a lost graphics context is explained until the browser restores it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start Farm" }).click();
  await expect(page.getByLabel("Farmhouse structure")).toBeVisible();
  const message = page.getByRole("alert").filter({ hasText: "The 3D view has stopped" });
  await expect(message).toHaveCount(0);

  const extension = await page.locator(".farm-canvas canvas").evaluateHandle((canvas) => {
    const lose = (canvas as HTMLCanvasElement).getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    lose.loseContext();
    return lose;
  });
  await expect(message).toBeVisible();
  await extension.evaluate((lose) => lose.restoreContext());
  await expect(message).toHaveCount(0);
});

test("New Farm asks before it replaces a Farm with progress", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New Farm" }).click();
  await expect(page.getByTestId("level-progress-badge")).toHaveAttribute("aria-label", /Level 1, 0 XP/);
  await page.evaluate((key) => {
    const save = JSON.parse(window.localStorage.getItem(key)!);
    save.farm.xp = 1;
    window.localStorage.setItem(key, JSON.stringify(save));
  }, demoSaveKey);
  await page.reload();

  await page.getByRole("button", { name: "New Farm" }).click();
  await expect(page.getByRole("button", { name: "Keep my Farm" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Start Farm" }).click();
  await expect(page.getByTestId("level-progress-badge")).toHaveAttribute("aria-label", /, 1 XP/);

  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "New Farm" }).click();
  await page.getByRole("button", { name: "Replace my Farm" }).click();
  await expect(page.getByTestId("level-progress-badge")).toHaveAttribute("aria-label", /, 0 XP/);
});

test("Escape leaves a menu panel first and then returns to play", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start Farm" }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Controls" }).click();
  await expect(page.getByRole("heading", { name: "Controls" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Start Farm" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Main menu" })).toHaveCount(0);
});

test("phones show game messages", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "New Farm" }).click();
  await expect(page.getByText("Demo farm reset")).toBeVisible();
});
