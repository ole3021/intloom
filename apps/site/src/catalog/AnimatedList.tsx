import { useContext, useEffect, useRef, type ReactNode } from "react";
import { MotionPaused } from "../motion/motion-provider.tsx";

export function AnimatedList({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const root = useRef<HTMLUListElement>(null);
  const seen = useRef(new WeakSet<Element>());
  const paused = useContext(MotionPaused);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Filtering replaces DOM rows that must be observed again.
  useEffect(() => {
    const list = root.current;
    if (!list) return;
    const rows = Array.from(list.children) as HTMLElement[];
    const animations: Animation[] = [];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry, index) => {
          if (!entry.isIntersecting) return;
          observer.unobserve(entry.target);
          if (paused || seen.current.has(entry.target)) return;
          seen.current.add(entry.target);
          animations.push(
            entry.target.animate(
              [
                { opacity: 0, transform: "translateY(18px) scale(0.985)" },
                {
                  opacity: 1,
                  transform: "translateY(-2px) scale(1)",
                  offset: 0.8,
                },
                { opacity: 1, transform: "translateY(0) scale(1)" },
              ],
              {
                duration: 480,
                delay: Math.min(index, 5) * 65,
                easing: "cubic-bezier(.22,1,.36,1)",
                fill: "backwards",
              },
            ),
          );
        });
      },
      { threshold: 0.12 },
    );
    rows.forEach((row) => {
      observer.observe(row);
    });
    const keydown = (event: KeyboardEvent) => {
      const buttons = Array.from(
        list.querySelectorAll<HTMLButtonElement>("li > button"),
      );
      const current = buttons.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      if (current < 0) return;
      if (event.key === "Enter" || event.key === " ") {
        event.stopPropagation();
        return;
      }
      let next = current;
      if (event.key === "ArrowDown")
        next = Math.min(buttons.length - 1, current + 1);
      else if (event.key === "ArrowUp") next = Math.max(0, current - 1);
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = buttons.length - 1;
      else return;
      event.preventDefault();
      event.stopPropagation();
      buttons[next]?.focus({ preventScroll: true });
      buttons[next]?.scrollIntoView({
        block: "nearest",
        behavior: paused ? "instant" : "smooth",
      });
    };
    list.addEventListener("keydown", keydown);
    return () => {
      observer.disconnect();
      animations.forEach((animation) => {
        animation.cancel();
      });
      list.removeEventListener("keydown", keydown);
    };
  }, [children, paused]);
  return (
    <ul ref={root} className={className}>
      {children}
    </ul>
  );
}
