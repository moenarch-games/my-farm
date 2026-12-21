import { useSyncExternalStore } from "react";
import type { CatalogDocument, FarmView } from "@my-farm/contracts";
import { readDemoSave } from "../../api";
import { currentScenarioId } from "../../scenarioRoutes";
import {
  EvidenceRecorder,
  buildEvidenceBundle,
  catalogIdentity,
  type BuildEvidenceResult,
  type CatalogIdentity,
  type EvidenceEntry,
  type EvidenceIdentity,
  type EvidenceRuntime,
  type EvidenceSave,
} from "./evidence";

export const SESSION_EVIDENCE_KEY = "my-farm.evidence.v1";

/**
 * The one session evidence buffer of this tab. It is mirrored to
 * sessionStorage, so a crash or reload in the same tab keeps it; it is never
 * sent anywhere.
 */
export const sessionEvidence = new EvidenceRecorder({
  load() {
    try {
      const raw = window.sessionStorage.getItem(SESSION_EVIDENCE_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      return Array.isArray(parsed) ? (parsed as EvidenceEntry[]) : null;
    } catch {
      return null;
    }
  },
  save(entries) {
    try {
      window.sessionStorage.setItem(SESSION_EVIDENCE_KEY, JSON.stringify(entries));
    } catch {
      // Storage may be unavailable; the in-memory buffer still works.
    }
  },
});

let latest: { catalog: CatalogIdentity | null; view: FarmView | null; version: number | null } = {
  catalog: null,
  view: null,
  version: null,
};

/** Tracks the newest authoritative catalog and Farm, used for identity and an opted-in save. */
export function noteSessionCatalog(catalog: CatalogDocument) {
  const identity = catalogIdentity(catalog);
  if (latest.catalog?.hash !== identity.hash) {
    sessionEvidence.record({ kind: "catalog", at_ms: Date.now(), catalog: identity });
  }
  latest = { ...latest, catalog: identity };
}

export function noteSessionFarm(version: number, view: FarmView) {
  latest = { ...latest, version, view };
}

let windowListenersInstalled = false;

/** Records uncaught errors and rejections; idempotent. */
export function installSessionEvidenceListeners() {
  if (windowListenersInstalled) {
    return;
  }
  windowListenersInstalled = true;
  window.addEventListener("error", (event) => {
    sessionEvidence.recordError("window", event.error ?? event.message);
  });
  window.addEventListener("unhandledrejection", (event) => {
    sessionEvidence.recordError("window", event.reason);
  });
}

export function sessionIdentity(runtime: EvidenceRuntime): EvidenceIdentity {
  return {
    runtime,
    build: {
      version: typeof __MY_FARM_VERSION__ === "string" ? __MY_FARM_VERSION__ : "unknown",
      commit: typeof __MY_FARM_COMMIT__ === "string" ? __MY_FARM_COMMIT__ : "unknown",
      mode: import.meta.env.MODE,
    },
    scenario: currentScenarioId(),
    user_agent: navigator.userAgent,
  };
}

/** What an opted-in save contains, shown before the player chooses it. */
export function saveDescription(runtime: EvidenceRuntime) {
  return runtime === "wasm_demo"
    ? "Your browser demo save: the whole Farm, including inventory, coins, Residents and any Resident names you chose."
    : "The current Farm snapshot from the local server: inventory, coins, Tasks, Residents and any Resident names you chose.";
}

function sessionSave(runtime: EvidenceRuntime): EvidenceSave | null {
  const description = saveDescription(runtime);
  const demoSave = runtime === "wasm_demo" ? readDemoSave() : null;
  if (demoSave !== null) {
    try {
      return { kind: "demo_save", description, data: JSON.parse(demoSave) };
    } catch {
      return { kind: "demo_save", description, data: demoSave };
    }
  }
  return latest.view ? { kind: "farm_view", description, data: latest.view } : null;
}

export function exportSessionEvidence(runtime: EvidenceRuntime, includeSave: boolean): BuildEvidenceResult {
  return buildEvidenceBundle({
    identity: sessionIdentity(runtime),
    catalog: latest.catalog,
    farmVersion: latest.version,
    entries: sessionEvidence.entries(),
    droppedEntries: sessionEvidence.droppedEntries(),
    residents: latest.view?.residents ?? [],
    save: includeSave ? sessionSave(runtime) : null,
    exportedAtMs: Date.now(),
  });
}

/** Saves the bundle through a local download; there is no upload path. */
export function downloadEvidence(json: string, exportedAtMs: number) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `my-farm-evidence-${new Date(exportedAtMs).toISOString().replace(/[:.]/g, "-")}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function useSessionEvidence() {
  return useSyncExternalStore(
    (listener) => sessionEvidence.subscribe(listener),
    () => sessionEvidence.entries(),
  );
}
