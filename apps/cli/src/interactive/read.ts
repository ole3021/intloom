import { useEffect, useEffectEvent, useState } from "react";
import { describeError } from "../i18n/common.ts";

export function useRead<T>(
  key: string,
  read:
    | ((signal: AbortSignal, progress: (data: T) => void) => Promise<T>)
    | undefined,
  interval = 0,
  debounce = 0,
) {
  const [snapshot, setSnapshot] = useState<{
    key: string;
    data?: T;
    partial?: boolean;
    error?: string;
  }>();
  const [revision, setRevision] = useState(0);
  const enabled = Boolean(read);
  const latest = useEffectEvent(
    (signal: AbortSignal, progress: (data: T) => void) =>
      read?.(signal, progress),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: A refresh explicitly restarts even an unchanged query.
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const data = await latest(signal, (data) => {
          if (signal.aborted) return;
          setSnapshot((previous) =>
            previous?.key === key &&
            previous.data !== undefined &&
            !previous.partial
              ? previous
              : { key, data, partial: true },
          );
        });
        if (!signal.aborted && data !== undefined) setSnapshot({ key, data });
      } catch (error) {
        if (!signal.aborted)
          setSnapshot((last) => ({
            ...(last?.key === key && last),
            key,
            error: describeError(error),
          }));
      }
      if (!signal.aborted && interval) timer = setTimeout(poll, interval);
    }
    if (debounce) timer = setTimeout(poll, debounce);
    else void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, revision, enabled, interval, debounce]);
  return {
    ...(enabled && snapshot?.key === key ? snapshot : {}),
    refresh: () => setRevision((x) => x + 1),
  };
}
