import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FarmClient, FarmConnectionStatus } from "@my-farm/game-client";
import type { CatalogDocument, FarmView } from "@my-farm/contracts";
import {
  connectionStatusMessage,
  createFarmCommandRunner,
  shouldApplyFarmSnapshot,
  type ApplyFarmSnapshot,
  type CommandOutcome,
} from "./farmCommandRunner";
import type { FarmVersionSource } from "../diagnostics/evidence";
import { noteSessionCatalog, noteSessionFarm, sessionEvidence } from "../diagnostics/sessionEvidence";

const clockIntervalMs = 2500;

export type FarmRuntime = ReturnType<typeof useFarmRuntime>;

/**
 * Owns synchronization with the authoritative farm (local server or WASM
 * demo): catalog, versioned snapshots, connection status, the UI clock, the
 * status message and the command boundary. It holds no gameplay state of its own.
 */
export function useFarmRuntime({
  client,
  initialMessage,
  loadedMessage,
}: {
  client: FarmClient;
  initialMessage: string;
  loadedMessage: string;
}) {
  const demoMode = client.runtime === "wasm_demo";
  const [catalog, setCatalog] = useState<CatalogDocument | null>(null);
  const [view, setView] = useState<FarmView | null>(null);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState(initialMessage);
  const [connectionStatus, setConnectionStatus] = useState<FarmConnectionStatus>(
    demoMode ? "synced" : "disconnected",
  );
  const [nowMs, setNowMs] = useState(Date.now());
  const [loadFailed, setLoadFailed] = useState(false);
  const versionRef = useRef(0);

  useLayoutEffect(() => {
    versionRef.current = version;
  }, [version]);

  const applyFarmSnapshot = useCallback<ApplyFarmSnapshot>((nextVersion, nextView, options = {}) => {
    if (!shouldApplyFarmSnapshot(versionRef.current, nextVersion, options)) {
      return false;
    }
    versionRef.current = nextVersion;
    noteSessionFarm(nextVersion, nextView);
    // New/reset snapshots may arrive before the next UI clock tick, or
    // after timers were suspended. Readiness must use current time too.
    setNowMs(Date.now());
    setView(nextView);
    setVersion(nextVersion);
    return true;
  }, []);

  /** Applies a non-Command snapshot and records the Farm version change as session evidence. */
  const applyTrackedSnapshot = useCallback(
    (source: FarmVersionSource, nextVersion: number, nextView: FarmView, options?: { force?: boolean }) => {
      const previous = versionRef.current;
      const applied = applyFarmSnapshot(nextVersion, nextView, options);
      if (applied && (source !== "poll" || nextVersion !== previous)) {
        sessionEvidence.record({ kind: "farm_version", at_ms: Date.now(), source, version: nextVersion, count: 1 });
      }
      return applied;
    },
    [applyFarmSnapshot],
  );

  const reportRuntimeError = useCallback((error: unknown) => {
    sessionEvidence.recordError("runtime", error);
    setMessage(error instanceof Error ? error.message : String(error));
  }, []);

  const adoptCatalog = useCallback((nextCatalog: CatalogDocument) => {
    noteSessionCatalog(nextCatalog);
    setCatalog(nextCatalog);
  }, []);

  const load = useCallback(async () => {
    const [catalogResponse, farmResponse] = await Promise.all([client.catalog(), client.farm()]);
    adoptCatalog(catalogResponse);
    applyTrackedSnapshot("load", farmResponse.version, farmResponse.view);
    setMessage(farmResponse.notice?.message ?? loadedMessage);
  }, [adoptCatalog, applyTrackedSnapshot, client, loadedMessage]);

  useEffect(() => {
    if (!demoMode) {
      return;
    }
    load().catch((error: unknown) => {
      setLoadFailed(true);
      reportRuntimeError(error);
    });
  }, [demoMode, load, reportRuntimeError]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
      if (!demoMode || loadFailed) {
        return;
      }
      client
        .farm()
        .then((farm) => {
          applyTrackedSnapshot("poll", farm.version, farm.view);
          if (farm.notice) {
            setMessage(farm.notice.message);
          }
        })
        .catch(reportRuntimeError);
    }, clockIntervalMs);
    return () => window.clearInterval(timer);
  }, [applyTrackedSnapshot, client, demoMode, loadFailed, reportRuntimeError]);

  useEffect(() => {
    if (demoMode || !client.connect) {
      return;
    }
    return client.connect({
      status(status) {
        setConnectionStatus(status);
        sessionEvidence.record({ kind: "connection", at_ms: Date.now(), status, count: 1 });
        setMessage(connectionStatusMessage(status));
      },
      catalog(nextCatalog) {
        adoptCatalog(nextCatalog);
      },
      farm(farm) {
        applyTrackedSnapshot("push", farm.version, farm.view, { force: true });
        if (farm.notice) {
          setMessage(farm.notice.message);
        }
      },
      error(errorMessage) {
        reportRuntimeError(errorMessage);
      },
    });
  }, [adoptCatalog, applyTrackedSnapshot, client, demoMode, reportRuntimeError]);

  const send = useMemo(
    () =>
      createFarmCommandRunner({
        client,
        currentVersion: () => versionRef.current,
        applySnapshot: applyFarmSnapshot,
        notify: setMessage,
        record: recordCommandOutcome,
      }),
    [applyFarmSnapshot, client],
  );

  /**
   * Resets the authoritative farm. `onReset` runs in the same update batch as
   * the new snapshot so feature owners can clear their transient UI with it.
   */
  const reset = useCallback(async (onReset?: () => void) => {
    const response = await client.reset();
    applyTrackedSnapshot("reset", response.version, response.view, { force: true });
    onReset?.();
    setMessage(response.notice?.message ?? (demoMode ? "Demo farm reset" : "Farm reset"));
  }, [applyTrackedSnapshot, client, demoMode]);

  return {
    demoMode,
    catalog,
    view,
    version,
    message,
    /** The browser demo could not start; only a page reload tries again. */
    loadFailed,
    notify: setMessage,
    connectionStatus,
    nowMs,
    send,
    reset,
  };
}

function recordCommandOutcome(outcome: CommandOutcome) {
  sessionEvidence.record({
    kind: "command",
    at_ms: Date.now(),
    expected_version: outcome.expectedVersion,
    command: outcome.command,
    accepted: outcome.accepted,
    error: outcome.error,
    version: outcome.version,
  });
}
