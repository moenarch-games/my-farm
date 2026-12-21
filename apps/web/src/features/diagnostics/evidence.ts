import type { CatalogDocument, FarmCommand, FarmResident } from "@my-farm/contracts";

/**
 * Bounded session evidence for diagnostics (#127): runtime/build/catalog
 * identity, Command outcomes, Farm versions and errors. Nothing here uploads
 * anything; a bundle only leaves the browser through an explicit export.
 */
export const EVIDENCE_SCHEMA = "my-farm.evidence.v1";
/** Ring-buffer bound: the newest entries are kept. */
export const EVIDENCE_MAX_ENTRIES = 200;
/** Every recorded string (error text, stacks) is cut to this many characters. */
export const EVIDENCE_MAX_TEXT = 500;
/** Upper bound for an exported bundle and for any imported evidence file. */
export const EVIDENCE_MAX_BYTES = 1_048_576;

const REDACTED = "[redacted]";
const DEFAULT_RESIDENT_NAMES = new Set(["Woman", "Man"]);

export type EvidenceRuntime = "http" | "wasm_demo";

export type EvidenceIdentity = {
  runtime: EvidenceRuntime;
  build: { version: string; commit: string; mode: string };
  scenario: string | null;
  user_agent: string;
};

export type CatalogIdentity = {
  hash: string;
  items: number;
  crops: number;
  recipes: number;
};

export type EvidenceErrorSource = "command" | "runtime" | "window" | "render";
export type FarmVersionSource = "load" | "poll" | "push" | "reset";

export type EvidenceEntry =
  | {
      kind: "command";
      at_ms: number;
      expected_version: number;
      command: FarmCommand;
      accepted: boolean;
      error: string | null;
      version: number | null;
    }
  | { kind: "farm_version"; at_ms: number; source: FarmVersionSource; version: number; count: number }
  | { kind: "connection"; at_ms: number; status: string; count: number }
  | { kind: "catalog"; at_ms: number; catalog: CatalogIdentity }
  | {
      kind: "error";
      at_ms: number;
      source: EvidenceErrorSource;
      message: string;
      stack: string | null;
      count: number;
    };

export type EvidenceSave =
  | { kind: "demo_save"; description: string; data: unknown }
  | { kind: "farm_view"; description: string; data: unknown };

export type EvidenceBundle = {
  schema: typeof EVIDENCE_SCHEMA;
  exported_at_ms: number;
  identity: EvidenceIdentity;
  catalog: CatalogIdentity | null;
  farm_version: number | null;
  redaction: { display_names: boolean; credentials: boolean; save_included: boolean };
  dropped_entries: number;
  entries: EvidenceEntry[];
  save: EvidenceSave | null;
};

const clip = (text: string) =>
  text.length > EVIDENCE_MAX_TEXT ? `${text.slice(0, EVIDENCE_MAX_TEXT - 1)}…` : text;

/** Stable, cheap content identity for the catalog the session actually loaded. */
export function catalogIdentity(catalog: CatalogDocument): CatalogIdentity {
  const text = JSON.stringify(catalog);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return {
    hash: `fnv1a32:${hash.toString(16).padStart(8, "0")}`,
    items: catalog.items.length,
    crops: catalog.crops.length,
    recipes: catalog.recipes.length,
  };
}

export type EvidenceStorage = {
  load(): EvidenceEntry[] | null;
  save(entries: EvidenceEntry[]): void;
};

/** Bounded in-memory buffer, optionally mirrored to storage so an error or reload preserves it. */
export class EvidenceRecorder {
  private buffer: EvidenceEntry[];
  private dropped = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: EvidenceStorage | null = null,
    private readonly maxEntries = EVIDENCE_MAX_ENTRIES,
  ) {
    this.buffer = (storage?.load() ?? []).slice(-maxEntries);
  }

  entries(): readonly EvidenceEntry[] {
    return this.buffer;
  }

  droppedEntries() {
    return this.dropped;
  }

  record(entry: EvidenceEntry) {
    const next = sanitizeEntry(entry);
    const last = this.buffer.at(-1);
    if (last && "count" in last && "count" in next && repeats(last, next)) {
      // Polls, pushes and reconnect loops would otherwise flood the buffer;
      // coalesce runs of the same entry, keeping the newest values.
      this.buffer = [...this.buffer.slice(0, -1), { ...next, count: last.count + next.count }];
    } else {
      this.buffer = [...this.buffer, next];
    }
    if (this.buffer.length > this.maxEntries) {
      this.dropped += this.buffer.length - this.maxEntries;
      this.buffer = this.buffer.slice(-this.maxEntries);
    }
    this.storage?.save(this.buffer);
    this.listeners.forEach((listener) => listener());
  }

  recordError(source: EvidenceErrorSource, error: unknown, atMs = Date.now()) {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error && error.stack ? error.stack : null;
    this.record({ kind: "error", at_ms: atMs, source, message, stack, count: 1 });
  }

  clear() {
    this.buffer = [];
    this.dropped = 0;
    this.storage?.save(this.buffer);
    this.listeners.forEach((listener) => listener());
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

function repeats(last: EvidenceEntry, next: EvidenceEntry) {
  switch (next.kind) {
    case "farm_version":
      return last.kind === "farm_version" && last.source === next.source;
    case "connection":
      return last.kind === "connection" && last.status === next.status;
    case "error":
      return (
        last.kind === "error" && last.source === next.source && last.message === next.message && last.stack === next.stack
      );
    default:
      return false;
  }
}

function sanitizeEntry(entry: EvidenceEntry): EvidenceEntry {
  if (entry.kind === "error") {
    return { ...entry, message: clip(entry.message), stack: entry.stack === null ? null : clip(entry.stack) };
  }
  if (entry.kind === "command") {
    return { ...entry, error: entry.error === null ? null : clip(entry.error) };
  }
  if (entry.kind === "connection") {
    return { ...entry, status: clip(entry.status) };
  }
  return entry;
}

/**
 * Removes connection credentials and tokens from free text: URL userinfo,
 * URL query strings, `token=`-style pairs and bearer headers.
 */
export function scrubCredentials(text: string) {
  return text
    .replace(/\bBearer\s+[^\s,;]+/gi, `Bearer ${REDACTED}`)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, `$1${REDACTED}@`)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#]*)\?[^\s#]*/gi, `$1?${REDACTED}`)
    .replace(
      /\b(access_token|refresh_token|token|secret|password|passwd|api[_-]?key|session|auth|authorization|credential)s?(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s&,;]+)/gi,
      `$1$2${REDACTED}`,
    );
}

/** Replaces player-chosen Resident display names with the Resident id. */
export function scrubDisplayNames(text: string, residents: readonly FarmResident[]) {
  return residents
    .filter((resident) => resident.display_name.trim().length >= 2 && !DEFAULT_RESIDENT_NAMES.has(resident.display_name))
    .sort((a, b) => b.display_name.length - a.display_name.length)
    .reduce(
      (scrubbed, resident) => scrubbed.split(resident.display_name).join(`[resident:${resident.id}]`),
      text,
    );
}

function redactEntry(entry: EvidenceEntry, residents: readonly FarmResident[]): EvidenceEntry {
  const scrub = (text: string) => scrubDisplayNames(scrubCredentials(text), residents);
  switch (entry.kind) {
    case "command": {
      const command =
        entry.command.type === "rename_resident" ? { ...entry.command, display_name: REDACTED } : entry.command;
      return { ...entry, command, error: entry.error === null ? null : scrub(entry.error) };
    }
    case "error":
      return { ...entry, message: scrub(entry.message), stack: entry.stack === null ? null : scrub(entry.stack) };
    case "connection":
      return { ...entry, status: scrub(entry.status) };
    default:
      return entry;
  }
}

export type BuildEvidenceInput = {
  identity: EvidenceIdentity;
  catalog: CatalogIdentity | null;
  farmVersion: number | null;
  entries: readonly EvidenceEntry[];
  droppedEntries?: number;
  residents: readonly FarmResident[];
  /** Only present when the player explicitly chose to include their save. */
  save?: EvidenceSave | null;
  exportedAtMs: number;
};

export type BuildEvidenceResult =
  | { ok: true; bundle: EvidenceBundle; json: string }
  | { ok: false; error: string };

/**
 * Builds a redacted, size-bounded bundle. Credentials and player-chosen
 * display names are always removed from the session log; a save is only
 * included when passed explicitly and is then exported as-is. When the
 * bundle exceeds the byte limit the oldest entries are dropped first.
 */
export function buildEvidenceBundle(input: BuildEvidenceInput): BuildEvidenceResult {
  const save = input.save ?? null;
  let entries = input.entries.map((entry) => redactEntry(entry, input.residents));
  let dropped = input.droppedEntries ?? 0;
  const identity = { ...input.identity, user_agent: clip(scrubCredentials(input.identity.user_agent)) };

  for (;;) {
    const bundle: EvidenceBundle = {
      schema: EVIDENCE_SCHEMA,
      exported_at_ms: input.exportedAtMs,
      identity,
      catalog: input.catalog,
      farm_version: input.farmVersion,
      redaction: { display_names: true, credentials: true, save_included: save !== null },
      dropped_entries: dropped,
      entries,
      save,
    };
    const json = JSON.stringify(bundle, null, 2);
    if (utf8Length(json) <= EVIDENCE_MAX_BYTES) {
      return { ok: true, bundle, json };
    }
    if (entries.length === 0) {
      return { ok: false, error: "The save is too large to export with the evidence. Export without the save." };
    }
    const cut = Math.max(1, Math.ceil(entries.length / 4));
    entries = entries.slice(cut);
    dropped += cut;
  }
}

function utf8Length(text: string) {
  return new TextEncoder().encode(text).length;
}

export type ParseEvidenceResult = { ok: true; bundle: EvidenceBundle } | { ok: false; error: string };

/** Validates an imported evidence file. Never throws; rejects oversized or malformed input. */
export function parseEvidenceBundle(text: string): ParseEvidenceResult {
  if (utf8Length(text) > EVIDENCE_MAX_BYTES) {
    return { ok: false, error: `Evidence file is larger than ${EVIDENCE_MAX_BYTES} bytes` };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: "Evidence file is not valid JSON" };
  }
  const problem = bundleProblem(value);
  return problem ? { ok: false, error: problem } : { ok: true, bundle: value as EvidenceBundle };
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isText = (value: unknown) => typeof value === "string" && value.length <= EVIDENCE_MAX_TEXT;
const isNullable = (value: unknown, check: (value: unknown) => boolean) => value === null || check(value);

function bundleProblem(value: unknown): string | null {
  if (!isObject(value)) {
    return "Evidence must be a JSON object";
  }
  if (value.schema !== EVIDENCE_SCHEMA) {
    return `Unsupported evidence schema: expected ${EVIDENCE_SCHEMA}`;
  }
  if (!isCount(value.exported_at_ms)) {
    return "exported_at_ms must be a nonnegative integer";
  }
  const identity = value.identity;
  if (
    !isObject(identity) ||
    (identity.runtime !== "http" && identity.runtime !== "wasm_demo") ||
    !isObject(identity.build) ||
    !isText(identity.build.version) ||
    !isText(identity.build.commit) ||
    !isText(identity.build.mode) ||
    !isNullable(identity.scenario, isText) ||
    !isText(identity.user_agent)
  ) {
    return "identity is missing or malformed";
  }
  if (!isNullable(value.catalog, isCatalogIdentity)) {
    return "catalog identity is malformed";
  }
  if (!isNullable(value.farm_version, isCount) || !isCount(value.dropped_entries)) {
    return "farm_version or dropped_entries is malformed";
  }
  const redaction = value.redaction;
  if (
    !isObject(redaction) ||
    typeof redaction.display_names !== "boolean" ||
    typeof redaction.credentials !== "boolean" ||
    typeof redaction.save_included !== "boolean"
  ) {
    return "redaction flags are malformed";
  }
  if (!Array.isArray(value.entries) || value.entries.length > EVIDENCE_MAX_ENTRIES) {
    return `entries must be an array of at most ${EVIDENCE_MAX_ENTRIES}`;
  }
  const badEntry = value.entries.findIndex((entry) => !isEntry(entry));
  if (badEntry >= 0) {
    return `entry ${badEntry} is malformed`;
  }
  const save = value.save;
  if (save !== null) {
    if (!isObject(save) || (save.kind !== "demo_save" && save.kind !== "farm_view") || !isText(save.description)) {
      return "save is malformed";
    }
  }
  if ((save !== null) !== redaction.save_included) {
    return "save presence does not match redaction.save_included";
  }
  return null;
}

function isCatalogIdentity(value: unknown) {
  return (
    isObject(value) &&
    typeof value.hash === "string" &&
    /^fnv1a32:[0-9a-f]{8}$/.test(value.hash) &&
    isCount(value.items) &&
    isCount(value.crops) &&
    isCount(value.recipes)
  );
}

function isEntry(value: unknown) {
  if (!isObject(value) || !isCount(value.at_ms)) {
    return false;
  }
  switch (value.kind) {
    case "command":
      return (
        isCount(value.expected_version) &&
        isObject(value.command) &&
        typeof value.command.type === "string" &&
        typeof value.accepted === "boolean" &&
        isNullable(value.error, isText) &&
        isNullable(value.version, isCount)
      );
    case "farm_version":
      return (
        ["load", "poll", "push", "reset"].includes(value.source as string) &&
        isCount(value.version) &&
        isCount(value.count)
      );
    case "connection":
      return isText(value.status) && isCount(value.count);
    case "catalog":
      return isCatalogIdentity(value.catalog);
    case "error":
      return (
        ["command", "runtime", "window", "render"].includes(value.source as string) &&
        isText(value.message) &&
        isNullable(value.stack, isText) &&
        isCount(value.count)
      );
    default:
      return false;
  }
}
