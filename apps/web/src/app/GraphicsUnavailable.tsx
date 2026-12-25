import { wikiPageHref } from "../scenarioRoutes";
import { BootScreen } from "./BootScreen";

/** Shown instead of the Farm when the browser cannot start 3D graphics. */
export function GraphicsUnavailable() {
  return (
    <BootScreen title="This game needs 3D graphics" label="3D graphics unavailable">
      <p>My Farm is drawn in 3D with WebGL 2, and this browser could not start it. You can try this:</p>
      <ul className="boot-screen__list">
        <li>Turn on hardware acceleration in the browser settings, then restart the browser.</li>
        <li>Open this page in a current version of Chrome, Edge, Firefox or Safari.</li>
        <li>Open it on another computer or phone.</li>
      </ul>
      <p>Your saved Farm is not affected.</p>
      <div className="boot-screen__actions">
        <button className="boot-screen__primary" type="button" onClick={() => window.location.reload()}>
          Try again
        </button>
        <a href={wikiPageHref()}>Read the Wiki</a>
      </div>
    </BootScreen>
  );
}
