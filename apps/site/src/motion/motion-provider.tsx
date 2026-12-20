import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useSiteLanguage } from "../site.ts";

export const MotionPaused = createContext(true);
const ToggleMotion = createContext(() => {});

export function MotionProvider({ children }: { children: ReactNode }) {
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return (
    <MotionPaused.Provider value={paused || reduced}>
      <ToggleMotion.Provider value={() => setPaused((value) => !value)}>
        {children}
      </ToggleMotion.Provider>
    </MotionPaused.Provider>
  );
}

export function useMotionControl() {
  return { paused: useContext(MotionPaused), toggle: useContext(ToggleMotion) };
}

export function MotionToggle() {
  const { paused, toggle } = useMotionControl();
  const zh = useSiteLanguage() === "zh";
  const action = zh ? (paused ? "继续" : "暂停") : paused ? "Resume" : "Pause";
  return (
    <button
      type="button"
      className="motion-toggle"
      aria-label={zh ? `${action}动效` : `${action} motion`}
      onClick={toggle}
    >
      <span aria-hidden="true">[</span>
      {action}
      <span aria-hidden="true">]</span>
    </button>
  );
}
