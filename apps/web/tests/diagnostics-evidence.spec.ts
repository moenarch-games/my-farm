import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// #127: an injected failure keeps a bounded, replayable evidence buffer and a
// recovery entrypoint; export is explicit, local and redacted by default.

const demoSaveKey = "my-farm.demo.save.v1";

async function exportEvidence(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export evidence" }).click();
  const path = await (await download).path();
  return JSON.parse(await readFile(path, "utf8"));
}

test("an injected render failure preserves replayable evidence and offers recovery", async ({ page }) => {
  await page.goto("/");
  await page.evaluate((key) => window.localStorage.removeItem(key), demoSaveKey);
  await page.reload();
  await page.getByRole("button", { name: "Start Farm" }).click();

  // One real Command through the public boundary: select the other Resident.
  const residents = page.getByLabel("Farm Residents");
  const buttons = residents.locator(".resident-compact-selector__button");
  await expect(buttons).toHaveCount(2);
  const unselected = buttons.filter({ hasNotText: "Selected" }).first();
  await unselected.click();
  await expect(residents.getByText("Selected")).toBeVisible();

  await page.evaluate(() => window.__myFarmInjectRenderFault?.());
  const recovery = page.getByRole("region", { name: "Farm error" });
  await expect(recovery).toBeVisible();
  await expect(recovery.getByRole("button", { name: "Reload Farm" })).toBeVisible();
  await expect(recovery.getByRole("button", { name: "Export evidence" })).toBeHidden();
  await recovery.getByText("Report this problem").click();
  await expect(recovery.getByText("Injected render fault")).toBeVisible();

  // The buffer survives a reload of the tab, so the recovery screen can be left and evidence still exported.
  const evidence = await exportEvidence(page);
  expect(evidence.schema).toBe("my-farm.evidence.v1");
  expect(evidence.identity.runtime).toBe("wasm_demo");
  expect(evidence.catalog.hash).toMatch(/^fnv1a32:[0-9a-f]{8}$/);
  expect(evidence.save).toBeNull();
  expect(evidence.redaction).toEqual({ display_names: true, credentials: true, save_included: false });
  const kinds = evidence.entries.map((entry: { kind: string }) => entry.kind);
  expect(kinds).toContain("catalog");
  expect(kinds).toContain("farm_version");
  const command = evidence.entries.find((entry: { kind: string }) => entry.kind === "command");
  expect(command).toMatchObject({ command: { type: "select_resident" }, accepted: true, error: null });
  expect(command.version).toBeGreaterThan(command.expected_version);
  const fault = evidence.entries.find((entry: { source?: string }) => entry.source === "render");
  expect(fault).toMatchObject({ kind: "error", source: "render", message: "Injected render fault" });

  await page.getByRole("button", { name: "Reload Farm" }).click();
  await page.getByRole("button", { name: "Diagnostics" }).click();
  await expect(page.getByLabel("Diagnostics")).toContainText(/[1-9]\d* errors/);

  // A save is only included after an explicit choice that explains it.
  await page.getByLabel("Include my farm save").check();
  await expect(page.getByLabel("Diagnostics")).toContainText("Resident names you chose");
  const withSave = await exportEvidence(page);
  expect(withSave.redaction.save_included).toBe(true);
  expect(withSave.save.kind).toBe("demo_save");
  expect(withSave.save.data).toBeTruthy();
});

test("diagnostics rejects malformed evidence files", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Diagnostics" }).click();
  await page.getByLabel("Check an evidence file").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"schema":"my-farm.evidence.v1","entries":"nope"}'),
  });
  await expect(page.getByLabel("Diagnostics")).toContainText("Rejected:");
});
