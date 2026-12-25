import { useEffect, useState } from "react";

let supported: boolean | null = null;

/** Whether this browser can create the WebGL 2 context that three.js needs. */
export function graphicsSupported(): boolean {
  if (supported === null) {
    const context = document.createElement("canvas").getContext("webgl2");
    supported = context !== null;
    // Browsers limit live contexts, so give the probe back at once.
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return supported;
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
