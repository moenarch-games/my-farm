import { useFarmSettings } from "../../farmSettings";
import { useMediaQuery } from "../../app/useMediaQuery";

/** True when the system asks for less motion or the player turned on Reduced Motion in Settings. */
export function usePrefersReducedMotion() {
  const systemReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const settings = useFarmSettings();
  return systemReducedMotion || settings.reducedMotion;
}
