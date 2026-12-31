import { useSyncExternalStore } from "react";

/** The Farm is drawn simply: without the sun's shadows, with less countryside. */
let simple = false;
const listeners = new Set<() => void>();

/** True on a device too slow for the full picture, once `simplifyGraphics` was called. */
export function useSimpleGraphics(): boolean {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => simple,
  );
}

/** Draws simply from now on, until the app is started again. */
export function simplifyGraphics() {
  if (simple) return;
  simple = true;
  for (const changed of listeners) changed();
}
