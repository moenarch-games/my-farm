/// <reference types="bun-types/test" />

import { describe, expect, test } from "bun:test";
import type { CatalogDocument, FarmResident } from "@my-farm/contracts";
import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_ENTRIES,
  EVIDENCE_MAX_TEXT,
  EvidenceRecorder,
  buildEvidenceBundle,
  catalogIdentity,
  parseEvidenceBundle,
  scrubCredentials,
  type EvidenceEntry,
  type EvidenceIdentity,
} from "./evidence";

const identity: EvidenceIdentity = {
  runtime: "wasm_demo",
  build: { version: "0.1.0", commit: "abc123", mode: "production" },
  scenario: null,
  user_agent: "test-agent",
};
const residents: FarmResident[] = [
  { id: "woman", display_name: "Greta Example" },
  { id: "man", display_name: "Man" },
];
const catalog = { items: [{}, {}], crops: [{}], recipes: [] } as unknown as CatalogDocument;

function memoryStorage(initial: EvidenceEntry[] | null = null) {
  const state = { saved: initial };
  return {
    state,
    load: () => state.saved,
    save: (entries: EvidenceEntry[]) => {
      state.saved = [...entries];
    },
  };
}

function bundleFor(entries: EvidenceEntry[], save: Parameters<typeof buildEvidenceBundle>[0]["save"] = null) {
  const result = buildEvidenceBundle({
    identity,
    catalog: catalogIdentity(catalog),
    farmVersion: 7,
    entries,
    residents,
    save,
    exportedAtMs: 1_000,
  });
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result;
}

describe("session evidence buffer", () => {
  test("keeps only the newest entries and counts what it dropped", () => {
    const recorder = new EvidenceRecorder(null, 3);
    for (let at = 0; at < 5; at += 1) {
      recorder.record({ kind: "connection", at_ms: at, status: `status-${at}`, count: 1 });
    }
    expect(recorder.entries().map((entry) => entry.at_ms)).toEqual([2, 3, 4]);
    expect(recorder.droppedEntries()).toBe(2);
  });

  test("coalesces runs of Farm version updates from the same source", () => {
    const recorder = new EvidenceRecorder();
    recorder.record({ kind: "farm_version", at_ms: 1, source: "poll", version: 3, count: 1 });
    recorder.record({ kind: "farm_version", at_ms: 2, source: "poll", version: 4, count: 1 });
    recorder.record({ kind: "farm_version", at_ms: 3, source: "push", version: 5, count: 1 });
    expect(recorder.entries()).toEqual([
      { kind: "farm_version", at_ms: 2, source: "poll", version: 4, count: 2 },
      { kind: "farm_version", at_ms: 3, source: "push", version: 5, count: 1 },
    ]);
  });

  test("coalesces a reconnect loop's repeated error into one counted entry", () => {
    const recorder = new EvidenceRecorder();
    for (let at = 0; at < 30; at += 1) {
      recorder.recordError("runtime", "Gameplay websocket disconnected", at);
    }
    recorder.recordError("runtime", "Other", 31);
    expect(recorder.entries()).toEqual([
      { kind: "error", at_ms: 29, source: "runtime", message: "Gameplay websocket disconnected", stack: null, count: 30 },
      { kind: "error", at_ms: 31, source: "runtime", message: "Other", stack: null, count: 1 },
    ]);
  });

  test("an error is preserved in storage and survives a reload", () => {
    const storage = memoryStorage();
    const recorder = new EvidenceRecorder(storage);
    recorder.recordError("render", new Error("x".repeat(EVIDENCE_MAX_TEXT * 2)), 5);

    const reloaded = new EvidenceRecorder(storage);
    const [entry] = reloaded.entries();
    expect(entry.kind).toBe("error");
    expect(entry.kind === "error" && entry.message.length).toBe(EVIDENCE_MAX_TEXT);
  });
});

describe("evidence export", () => {
  test("omits credentials, tokens and player-chosen display names by default", () => {
    const { bundle, json } = bundleFor([
      {
        kind: "command",
        at_ms: 1,
        expected_version: 2,
        command: { type: "rename_resident", resident_id: "woman", display_name: "Greta Example" },
        accepted: false,
        error: "Greta Example is busy",
        version: 2,
      },
      {
        kind: "error",
        at_ms: 2,
        source: "runtime",
        message: "fetch ws://player:hunter2@127.0.0.1:8081/ws?token=s3cret failed; Authorization: Bearer abc.def",
        stack: null,
        count: 1,
      },
    ]);

    expect(json).not.toContain("Greta");
    expect(json).not.toContain("hunter2");
    expect(json).not.toContain("s3cret");
    expect(json).not.toContain("abc.def");
    expect(bundle.entries[0]).toMatchObject({
      command: { type: "rename_resident", resident_id: "woman", display_name: "[redacted]" },
      error: "[resident:woman] is busy",
    });
    expect(bundle.redaction).toEqual({ display_names: true, credentials: true, save_included: false });
    expect(bundle.save).toBeNull();
  });

  test("includes a save only when explicitly passed", () => {
    const { bundle } = bundleFor([], { kind: "demo_save", description: "Demo save", data: { coins: 4 } });
    expect(bundle.redaction.save_included).toBe(true);
    expect(bundle.save).toEqual({ kind: "demo_save", description: "Demo save", data: { coins: 4 } });
  });

  test("drops the oldest entries to stay within the byte limit", () => {
    const entries: EvidenceEntry[] = Array.from({ length: EVIDENCE_MAX_ENTRIES }, (_, at) => ({
      kind: "error",
      at_ms: at,
      source: "window",
      message: "m".repeat(EVIDENCE_MAX_TEXT),
      stack: "s".repeat(EVIDENCE_MAX_TEXT),
      count: 1,
    }));
    const big = { kind: "farm_view" as const, description: "view", data: "v".repeat(EVIDENCE_MAX_BYTES - 150_000) };
    const { bundle, json } = bundleFor(entries, big);
    expect(new TextEncoder().encode(json).length).toBeLessThanOrEqual(EVIDENCE_MAX_BYTES);
    expect(bundle.dropped_entries).toBeGreaterThan(0);
    expect(bundle.entries.at(-1)?.at_ms).toBe(EVIDENCE_MAX_ENTRIES - 1);

    const tooBig = buildEvidenceBundle({
      identity,
      catalog: null,
      farmVersion: null,
      entries: [],
      residents,
      save: { kind: "farm_view", description: "view", data: "v".repeat(EVIDENCE_MAX_BYTES) },
      exportedAtMs: 1,
    });
    expect(tooBig.ok).toBe(false);
  });

  test("scrubs URL query strings and key=value secrets", () => {
    expect(scrubCredentials("https://h/x?a=1&b=2 api_key=zz password: 'p w'")).toBe(
      "https://h/x?[redacted] api_key=[redacted] password: [redacted]",
    );
  });
});

describe("evidence import", () => {
  test("an exported bundle round-trips", () => {
    const { json, bundle } = bundleFor([
      { kind: "catalog", at_ms: 1, catalog: catalogIdentity(catalog) },
      { kind: "farm_version", at_ms: 2, source: "load", version: 3, count: 1 },
      { kind: "connection", at_ms: 3, status: "synced", count: 2 },
      {
        kind: "command",
        at_ms: 4,
        expected_version: 3,
        command: { type: "select_resident", resident_id: "woman" },
        accepted: true,
        error: null,
        version: 4,
      },
    ]);
    expect(parseEvidenceBundle(json)).toEqual({ ok: true, bundle });
  });

  test("rejects malformed, foreign and oversized input without throwing", () => {
    const valid = JSON.parse(bundleFor([]).json);
    const cases: [string, string][] = [
      ["{", "not valid JSON"],
      ["[]", "JSON object"],
      [JSON.stringify({ ...valid, schema: "other" }), "Unsupported evidence schema"],
      [JSON.stringify({ ...valid, identity: { runtime: "cloud" } }), "identity"],
      [JSON.stringify({ ...valid, entries: [{ kind: "mystery", at_ms: 1 }] }), "entry 0"],
      [JSON.stringify({ ...valid, entries: [{ kind: "connection", at_ms: -1, status: "x", count: 1 }] }), "entry 0"],
      [JSON.stringify({ ...valid, entries: new Array(EVIDENCE_MAX_ENTRIES + 1).fill(null) }), "at most"],
      [JSON.stringify({ ...valid, save: { kind: "demo_save", description: "d", data: 1 } }), "save presence"],
      [" ".repeat(EVIDENCE_MAX_BYTES + 1), "larger than"],
    ];
    for (const [text, message] of cases) {
      const result = parseEvidenceBundle(text);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain(message);
    }
  });
});
