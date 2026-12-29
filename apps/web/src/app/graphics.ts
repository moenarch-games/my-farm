import { useEffect, useState, useSyncExternalStore } from "react";

let supported: boolean | null = null;
/** The Farm is drawn simply: without the sun's shadows, with less countryside. */
let simple = false;
const listeners = new Set<() => void>();

/** Whether this browser can create the WebGL 2 context that three.js needs. */
export function graphicsSupported(): boolean {
  if (supported === null) {
    const context = document.createElement("canvas").getContext("webgl2");
    supported = context !== null;
    if (context && drawnBySoftware(context)) simple = true;
    // Browsers limit live contexts, so give the probe back at once.
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return supported;
}

/** Whether the processor has to draw every picture because there is no graphics card to do it. */
function drawnBySoftware(context: WebGL2RenderingContext) {
  const info = context.getExtension("WEBGL_debug_renderer_info");
  const name = String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER));
  return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name);
}

/** True on a device too slow for the full picture: from the start without a graphics card, or once `simplifyGraphics` was called. */
export function useSimpleGraphics(): boolean {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => simple,
  );
}

/** Draws simply from now on, until the page is loaded again. */
export function simplifyGraphics() {
  if (simple) return;
  simple = true;
  for (const changed of listeners) changed();
}

/** The error three.js throws when a context is refused after the probe succeeded. */
export function isGraphicsUnavailableError(error: Error): boolean {
  return /creating WebGL context/i.test(error.message);
}

/** True from the moment the browser takes the graphics context away until it gives it back. */
export function useGraphicsLost(): boolean {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const onLost = () => setLost(true);
    const onRestored = () => setLost(false);
    // These events do not bubble, but they pass the document while capturing.
    document.addEventListener("webglcontextlost", onLost, true);
    document.addEventListener("webglcontextrestored", onRestored, true);
    return () => {
      document.removeEventListener("webglcontextlost", onLost, true);
      document.removeEventListener("webglcontextrestored", onRestored, true);
    };
  }, []);
  return lost;
}
