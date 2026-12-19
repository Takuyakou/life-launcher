import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { reorderRect } from "../../app/dropTargets";
import { useReorderMotion } from "../../hooks/dnd/useReorderMotion";
import type { SectionId } from "./libraryPreferences";

type List = SectionId | "sections";
type Drag = {
  owner: HTMLElement;
  row: HTMLElement;
  list: List;
  source: string;
  label: string;
  id: number;
  x: number;
  y: number;
  active: boolean;
};
type Preview = {
  icon: ReactNode;
  source: string;
  label: string;
  x: number;
  y: number;
  target?: string;
  placement?: "before" | "after";
};

function hit(d: Drag, x: number, y: number) {
  const parent = d.row.parentElement;
  if (!parent || !d.row.isConnected || !d.owner.isConnected) return;
  const bounds = parent.getBoundingClientRect();
  const under = document.elementFromPoint(x, y);
  if (
    !under ||
    !parent.contains(under) ||
    x < bounds.left ||
    x > bounds.right ||
    y < bounds.top ||
    y > bounds.bottom
  )
    return;
  for (const child of parent.children) {
    if (!(child instanceof HTMLElement) || !child.dataset.libraryId) continue;
    const r = reorderRect(child);
    if (d.list === "folders" && child.firstElementChild)
      r.height = child.firstElementChild.getBoundingClientRect().height;
    if (y >= r.top && y <= r.bottom) {
      return {
        target: child.dataset.libraryId,
        placement: y < r.top + r.height / 2 ? ("before" as const) : ("after" as const),
      };
    }
  }
  return undefined;
}

export function useLibraryDrag(
  move: (list: List, source: string, target: string, after: boolean) => void,
) {
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const suppress = useRef(false);
  useReorderMotion("data-library-id", preview?.source, preview?.target, preview?.placement);
  function cancel() {
    const d = drag.current;
    drag.current = null;
    if (d?.owner.hasPointerCapture(d.id)) d.owner.releasePointerCapture(d.id);
    setPreview(undefined);
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drag.current) {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape, true);
    };
  }, []);
  function bind(list: List, source: string, label: string, icon: ReactNode) {
    return {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (e.button !== 0 || !e.isPrimary) return;
        const owner = e.currentTarget;
        if (list === "folders") {
          if ((e.target as Element).closest("button")) return;
          // Pointer capture owns the gesture. Do not start a second, native drag.
          e.preventDefault();
          owner.focus({ preventScroll: true });
        }
        const row = owner.closest<HTMLElement>("[data-library-id]");
        if (!row) return;
        suppress.current = false;
        owner.setPointerCapture(e.pointerId);
        drag.current = {
          owner,
          row,
          list,
          source,
          label,
          x: e.clientX,
          y: e.clientY,
          id: e.pointerId,
          active: false,
        };
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const x = e.clientX,
          y = e.clientY;
        if (!d.active && Math.hypot(d.x - x, d.y - y) < 6) return;
        d.active = suppress.current = true;
        const scroll = d.row.closest(".instructionTreeScroll");
        if (scroll) {
          const r = scroll.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
            scroll.scrollTop += y < r.top + 24 ? -10 : y > r.bottom - 24 ? 10 : 0;
        }
        setPreview({ source, label, icon, x, y, ...hit(d, x, y) });
      },
      onPointerUp(e: PointerEvent<HTMLElement>) {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const result = d.active ? hit(d, e.clientX, e.clientY) : undefined;
        cancel();
        if (result) move(list, source, result.target, result.placement === "after");
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onClickCapture(e: React.MouseEvent) {
        if (list === "folders" && (e.target as Element).closest("button")) return;
        if (suppress.current && e.detail > 0) {
          e.stopPropagation();
          e.preventDefault();
        }
        suppress.current = false;
      },
    };
  }
  const ghost =
    preview &&
    createPortal(
      <div
        aria-hidden="true"
        className="libraryGhost"
        style={{
          left: Math.max(4, Math.min(preview.x + 12, innerWidth - 200)),
          top: Math.max(4, Math.min(preview.y + 10, innerHeight - 44)),
        }}
      >
        {preview.icon}
        <span>{preview.label}</span>
      </div>,
      document.body,
    );
  return { bind, ghost, source: preview?.source };
}
