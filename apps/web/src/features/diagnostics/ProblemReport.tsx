import { DiagnosticsPanel } from "./DiagnosticsPanel";
import type { EvidenceRuntime } from "./evidence";

const issuesUrl = "https://github.com/moenarch-games/my-farm/issues";

/** The technical side of a failure screen, closed until the player wants to report the problem. */
export function ProblemReport({ runtime, message }: { runtime: EvidenceRuntime; message: string }) {
  return (
    <details className="problem-report">
      <summary>Report this problem</summary>
      <p>
        Error: <code>{message}</code>
      </p>
      <p>
        Export the session evidence below and attach it to an{" "}
        <a href={issuesUrl} target="_blank" rel="noreferrer">
          issue on GitHub
        </a>
        . Reloading the page keeps the evidence in this tab.
      </p>
      <DiagnosticsPanel runtime={runtime} />
    </details>
  );
}
