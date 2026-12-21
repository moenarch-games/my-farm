import { useState, type ChangeEvent } from "react";
import { EVIDENCE_MAX_BYTES, parseEvidenceBundle, type EvidenceRuntime } from "./evidence";
import {
  downloadEvidence,
  exportSessionEvidence,
  saveDescription,
  sessionEvidence,
  useSessionEvidence,
} from "./sessionEvidence";

/**
 * Explicit, local-only evidence export. Credentials and player-chosen names
 * are always left out; the save is only added when the player ticks the box.
 */
export function DiagnosticsPanel({ runtime }: { runtime: EvidenceRuntime }) {
  const entries = useSessionEvidence();
  const [includeSave, setIncludeSave] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const errorCount = entries.filter((entry) => entry.kind === "error").length;
  const commandCount = entries.filter((entry) => entry.kind === "command").length;

  const exportEvidence = () => {
    const result = exportSessionEvidence(runtime, includeSave);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    downloadEvidence(result.json, result.bundle.exported_at_ms);
    setStatus(
      `Exported ${result.bundle.entries.length} entries${result.bundle.save ? " with your save" : " without a save"}.`,
    );
  };

  const checkEvidenceFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    if (file.size > EVIDENCE_MAX_BYTES) {
      setImportStatus(`Rejected: the file is larger than ${EVIDENCE_MAX_BYTES} bytes.`);
      return;
    }
    const result = parseEvidenceBundle(await file.text());
    setImportStatus(
      result.ok
        ? `Valid evidence: ${result.bundle.identity.runtime} build ${result.bundle.identity.build.commit}, ${result.bundle.entries.length} entries, ${result.bundle.save ? "includes a save" : "no save"}.`
        : `Rejected: ${result.error}.`,
    );
  };

  return (
    <div className="main-menu__diagnostics" aria-label="Diagnostics">
      <p>
        Session evidence: {entries.length} entries ({commandCount} Commands, {errorCount} errors). It stays in this
        browser tab and is never uploaded. Exports leave out connection details and Resident names you chose.
      </p>
      <label>
        <span>Include my farm save</span>
        <input
          type="checkbox"
          checked={includeSave}
          onChange={(event) => setIncludeSave(event.target.checked)}
        />
      </label>
      {includeSave ? <small className="main-menu__diagnostics-note">{saveDescription(runtime)}</small> : null}
      <div className="main-menu__diagnostics-actions">
        <button className="main-menu__primary" type="button" onClick={exportEvidence}>
          Export evidence
        </button>
        <button
          type="button"
          onClick={() => {
            sessionEvidence.clear();
            setStatus("Session evidence cleared.");
          }}
        >
          Clear
        </button>
      </div>
      {status ? <small role="status">{status}</small> : null}
      <label className="main-menu__diagnostics-import">
        <span>Check an evidence file</span>
        <input type="file" accept="application/json,.json" onChange={checkEvidenceFile} />
      </label>
      {importStatus ? <small role="status">{importStatus}</small> : null}
    </div>
  );
}
