import { Component, type ErrorInfo, type ReactNode } from "react";
import type { EvidenceRuntime } from "./evidence";
import { GraphicsUnavailable } from "../../app/GraphicsUnavailable";
import { isGraphicsUnavailableError } from "../../app/graphics";
import { ProblemReport } from "./ProblemReport";
import { sessionEvidence } from "./sessionEvidence";

type State = { error: Error | null };

/**
 * Recovery entrypoint: a render error is recorded in the session evidence
 * (which persists across a reload of this tab) and the player can export it
 * or reload the Farm. Nothing is uploaded automatically.
 */
export class FarmErrorBoundary extends Component<{ runtime: EvidenceRuntime; children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    sessionEvidence.record({
      kind: "error",
      at_ms: Date.now(),
      source: "render",
      message: error.message,
      stack: [error.stack, info.componentStack].filter(Boolean).join("\n") || null,
      count: 1,
    });
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    if (isGraphicsUnavailableError(this.state.error)) {
      return <GraphicsUnavailable />;
    }
    return (
      <main className="app">
        <section className="main-menu" aria-label="Farm error">
          <div className="main-menu__panel">
            <div className="main-menu__title">
              <span>My Farm</span>
              <h1>The Farm view stopped</h1>
            </div>
            <p>
              The game hit an error and cannot draw your Farm. The Farm itself is unchanged. Reload to go on playing.
            </p>
            <div className="main-menu__actions">
              <button className="main-menu__primary" type="button" onClick={() => window.location.reload()}>
                Reload Farm
              </button>
            </div>
            <ProblemReport runtime={this.props.runtime} message={this.state.error.message} />
          </div>
        </section>
      </main>
    );
  }
}
