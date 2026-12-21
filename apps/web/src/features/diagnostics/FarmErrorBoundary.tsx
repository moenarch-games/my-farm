import { Component, type ErrorInfo, type ReactNode } from "react";
import type { EvidenceRuntime } from "./evidence";
import { DiagnosticsPanel } from "./DiagnosticsPanel";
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
    return (
      <main className="app">
        <section className="main-menu" aria-label="Farm error">
          <div className="main-menu__panel">
            <div className="main-menu__title">
              <span>My Farm</span>
              <h1>Something went wrong</h1>
            </div>
            <p>
              The Farm view stopped after an error: {this.state.error.message}. Your Farm is unchanged. The session
              evidence below was kept so you can export it before reloading.
            </p>
            <DiagnosticsPanel runtime={this.props.runtime} />
            <div className="main-menu__actions">
              <button className="main-menu__primary" type="button" onClick={() => window.location.reload()}>
                Reload Farm
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }
}
