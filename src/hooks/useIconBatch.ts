import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";

type Sources = Record<string, string>;

// Icon requests finish independently. Publish ready icons together without waiting for the slowest.
export function useIconBatch(setSources: Dispatch<SetStateAction<Sources>>) {
  const pending = useRef(new Map<string, { source: string | null; current: () => boolean }>());
  const frame = useRef<number | null>(null);
  useEffect(() => {
    const batch = pending.current;
    return () => {
      if (frame.current !== null) window.cancelAnimationFrame(frame.current);
      frame.current = null;
      batch.clear();
    };
  }, []);
  return useCallback(
    (id: string, source: string | null, current: () => boolean) => {
      pending.current.set(id, { source, current });
      if (frame.current !== null) return;
      frame.current = window.requestAnimationFrame(() => {
        frame.current = null;
        const batch = Array.from(pending.current).filter(([, icon]) => icon.current());
        pending.current.clear();
        if (!batch.length) return;
        setSources((previous) => {
          const next = { ...previous };
          for (const [key, icon] of batch) {
            if (icon.source) next[key] = icon.source;
            else delete next[key];
          }
          return next;
        });
      });
    },
    [setSources],
  );
}
