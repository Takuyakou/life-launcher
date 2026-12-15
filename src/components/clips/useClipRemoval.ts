import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Toast, ToastOptions, ToastTone } from "../../app/dashboardTypes";
import { editClipCollection } from "../../tauri";
import type { ClipCollection, ClipImportResult } from "../../types";

type Removal = { path: string; id: string; toastId: number };

function normalizePath(value: string): string {
  return value.replace(/\//g, "\\").replace(/\\+$/, "").toLocaleLowerCase();
}

function pathWithin(path: string, parent: string): boolean {
  const normalizedPath = normalizePath(path);
  const normalizedParent = normalizePath(parent);
  return normalizedPath === normalizedParent || normalizedPath.startsWith(`${normalizedParent}\\`);
}

// Keep the media intact until Undo expires. Switching documents must neither
// lose the pending operation nor apply its result to a different collection.
export function useClipRemoval(
  collection: ClipCollection | null,
  toasts: Toast[],
  showToast: (tone: ToastTone, message: string, options?: ToastOptions) => number,
  dismissToast: (id: number) => void,
  onSaved: (collection: ClipCollection) => void,
) {
  const [pending, setPending] = useState<Removal[]>([]);
  const pendingRef = useRef<Removal[]>(pending);
  // Toast expiry, import results and pagehide can all arrive before React renders.
  const updatePending = useCallback((update: (list: Removal[]) => Removal[]) => {
    pendingRef.current = update(pendingRef.current);
    setPending(pendingRef.current);
  }, []);
  const removalTail = useRef(Promise.resolve());
  const committing = useRef(new Map<number, Promise<boolean>>());
  const imports = useRef(new Map<number, Set<Promise<void>>>());

  const withImport = useCallback(
    async (path: string, run: () => Promise<ClipImportResult>) => {
      const target = normalizePath(path);
      const candidates = pendingRef.current.filter((r) => normalizePath(r.path) === target);
      if (!candidates.length) return run();
      // Rust identifies duplicates by canonical ID, not by the pasted URL. Hold
      // only earlier removals until this request has returned the actual ID.
      const waiting: Promise<boolean>[] = [];
      let release!: () => void;
      const hold = new Promise<void>((resolve) => { release = resolve; });
      for (const { toastId } of candidates) {
        const writing = committing.current.get(toastId);
        if (writing) waiting.push(writing);
        else {
          const holds = imports.current.get(toastId) ?? new Set<Promise<void>>();
          holds.add(hold);
          imports.current.set(toastId, holds);
        }
      }
      try {
        if (waiting.length) await Promise.all(waiting);
        const result = await run();
        const match = candidates.find((r) => r.id === result.id);
        if (match && ["added", "updated", "duplicate"].includes(result.status) &&
            pendingRef.current.some((r) => r.toastId === match.toastId)) {
          updatePending((list) => list.filter((r) => r.toastId !== match.toastId));
          dismissToast(match.toastId);
        }
        return result;
      } finally {
        for (const { toastId } of candidates) {
          const holds = imports.current.get(toastId);
          if (holds?.delete(hold) && !holds.size) imports.current.delete(toastId);
        }
        release();
      }
    },
    [dismissToast, updatePending],
  );

  const commitRemoval = useCallback(
    ({ toastId }: Removal) => {
      const existing = committing.current.get(toastId);
      if (existing) return existing;
      const task = (async () => {
        const holds = imports.current.get(toastId);
        if (holds) await Promise.all(holds);
        // Wait for imports before joining the write queue so a held import cannot wait on itself.
        const previous = removalTail.current;
        let release!: () => void;
        removalTail.current = new Promise<void>(resolve => { release = resolve; });
        await previous;
        try {
          const item = pendingRef.current.find((r) => r.toastId === toastId);
          if (!item) return true;
          onSaved(await editClipCollection(item.path, { type: "remove", id: item.id }));
          return true;
        } catch (error) {
          showToast("error", "クリップを消せませんでした", { detail: String(error) });
          return false;
        } finally {
          release();
          updatePending((list) => list.filter((r) => r.toastId !== toastId));
        }
      })().finally(() => committing.current.delete(toastId));
      committing.current.set(toastId, task);
      return task;
    },
    [onSaved, showToast, updatePending],
  );

  const visible = useMemo(() => {
    if (!collection || !pending.length) return collection;
    const target = normalizePath(collection.path);
    const ids = new Set(
      pending.filter((r) => normalizePath(r.path) === target).map((r) => r.id),
    );
    if (ids.size === 0) return collection;
    return { ...collection, items: collection.items.filter((item) => !ids.has(item.id)) };
  }, [collection, pending]);

  const remove = useCallback(
    (id: string) => {
      if (!collection || !collection.items.some((item) => item.id === id)) return;
      const target = normalizePath(collection.path);
      if (pendingRef.current.some((r) => normalizePath(r.path) === target && r.id === id)) return;
      const toastId = showToast("neutral", "クリップを消しました", {
        durationMs: 5000,
        onAction: async () => {
          if (committing.current.has(toastId)) return false;
          updatePending((list) => list.filter((r) => r.toastId !== toastId));
          return true;
        },
      });
      updatePending((list) => [...list, { id, path: collection.path, toastId }]);
    },
    [collection, showToast, updatePending],
  );

  const flushForPath = useCallback(
    async (path: string) => {
      const target = normalizePath(path);
      const due = pendingRef.current.filter((r) => normalizePath(r.path) === target);
      const results = await Promise.all(due.map(item => {
        dismissToast(item.toastId);
        return commitRemoval(item);
      }));
      if (results.includes(false)) throw new Error("削除できなかったため並べ替えを中止しました");
    },
    [commitRemoval, dismissToast],
  );

  const remapPath = useCallback((oldPath: string, newPath: string) => {
    updatePending((list) =>
      list.map((r) =>
        pathWithin(r.path, oldPath) ? { ...r, path: newPath + r.path.slice(oldPath.length) } : r,
      ),
    );
  }, [updatePending]);

  const dropPath = useCallback(
    (path: string) => {
      const removed = pendingRef.current.filter((r) => pathWithin(r.path, path));
      if (!removed.length) return;
      for (const item of removed) {
        dismissToast(item.toastId);
      }
      updatePending((list) => list.filter((r) => !pathWithin(r.path, path)));
    },
    [dismissToast, updatePending],
  );

  useEffect(() => {
    for (const item of pending) {
      if (toasts.some((t) => t.id === item.toastId) || committing.current.has(item.toastId)) {
        continue;
      }
      void commitRemoval(item);
    }
  }, [pending, toasts, commitRemoval]);

  // Flush pending removals if the window is unloading before the Undo timer finishes.
  useEffect(() => {
    const flushOnUnload = () => {
      for (const item of pendingRef.current) {
        if (!imports.current.has(item.toastId)) void commitRemoval(item);
      }
    };
    window.addEventListener("beforeunload", flushOnUnload);
    window.addEventListener("pagehide", flushOnUnload);
    return () => {
      window.removeEventListener("beforeunload", flushOnUnload);
      window.removeEventListener("pagehide", flushOnUnload);
    };
  }, [commitRemoval]);

  return { visible, remove, withImport, flushForPath, remapPath, dropPath };
}
