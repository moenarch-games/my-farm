import { useEffect, useState } from "react";

declare global {
  interface Window {
    /** Dev builds only: makes the Farm view throw on its next render (diagnostics tests). */
    __myFarmInjectRenderFault?: () => void;
  }
}

/** Lets dev-server tests inject a render failure to exercise the recovery path. Inert in production builds. */
export function DevFaultInjector() {
  const [fault, setFault] = useState(false);
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }
    window.__myFarmInjectRenderFault = () => setFault(true);
    return () => {
      delete window.__myFarmInjectRenderFault;
    };
  }, []);
  if (fault) {
    throw new Error("Injected render fault");
  }
  return null;
}
