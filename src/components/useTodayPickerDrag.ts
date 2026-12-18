import { useCallback, useEffect, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent } from "react";
import { capturePointer, releasePointer } from "../app/pointerCapture";
import { TODAY_ITEM_LIMIT } from "../constants";
import type { TodayPickerDialogProps } from "./todayPickerTypes";

type Origin = { key: string } | { index: number };
type Carry = { origin: Origin; color: string; text: string };

export function useTodayPickerDrag(props: TodayPickerDialogProps) {
  const {
    todayPickerDraftItems: items,
    todayPickerSaving,
    rows,
  } = props;
  const { setTodayPickerDragIndex: setIndex } = rows;
  const [carry, setCarry] = useState<Carry | null>(null);
  const originRef = useRef<Origin | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const pointer = useRef<{
    id: number;
    el: HTMLElement;
    x: number;
    y: number;
    started: boolean;
  } | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const destination = useRef<HTMLElement>(null);
  // WebView2 can dispatch a click to the capture owner after pointerup, even
  // for a cancelled drop. Keep this flag through reset until the next press.
  const dragged = useRef(false);

  const reset = useCallback(() => {
    const p = pointer.current;
    pointer.current = null;
    if (p) releasePointer(p.el, p.id);
    setHover(null);
    originRef.current = null;
    setCarry(null);
    setIndex(null);
  }, [setIndex]);

  useEffect(() => {
    if (!carry) return;
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        reset();
      }
    }
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", reset);
    };
  }, [carry, reset]);

  function targetAt(x: number, y: number) {
    const origin = originRef.current;
    if (!origin || todayPickerSaving) return null;
    const target = document.elementFromPoint(x, y);
    if (!target || !destination.current?.contains(target)) return null;
    const slot = target.closest<HTMLElement>("[data-today-picker-slot-index]");
    if ("index" in origin) {
      if (!slot) return null;
      const index = Math.min(Number(slot.dataset.todayPickerSlotIndex), items.length - 1);
      return index === origin.index ? null : index;
    }
    if (items.length >= TODAY_ITEM_LIMIT) return null;
    return slot ? Math.min(Number(slot.dataset.todayPickerSlotIndex), items.length) : items.length;
  }

  function finish(x: number, y: number) {
    const index = targetAt(x, y);
    const origin = originRef.current;
    if (index !== null && origin) {
      if ("index" in origin) rows.moveTodayPickerItem(origin.index, index);
      else {
        const candidate =
          props.todayPickerVisibleNextSteps.find((c) => c.key === origin.key) ??
          props.todayPickerVisibleWishlist.find((c) => c.key === origin.key);
        if (candidate) rows.chooseTodayCandidate(candidate, index);
      }
    }
    reset();
  }

  // Pointer capture keeps internal moves independent of WebView2's file drop handling.
  // Retain native drag for input devices where capture is unavailable.
  function source(origin: Origin, text: string, enabled: boolean) {
    function begin(el: HTMLElement) {
      dragged.current = true;
      const color =
        getComputedStyle(el).getPropertyValue("--project-color").trim() || "var(--good)";
      originRef.current = origin;
      setCarry({ origin, text, color });
      if (preview.current) preview.current.hidden = !pointer.current;
      if ("index" in origin) setIndex(origin.index);
    }
    return {
      draggable: enabled,
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (
          !enabled ||
          !event.isPrimary ||
          event.button !== 0 ||
          (event.target as Element).closest(".todayPickerRemoveButton")
        )
          return;
        dragged.current = false;
        if (!capturePointer(event.currentTarget, event.pointerId)) return;
        pointer.current = {
          id: event.pointerId,
          el: event.currentTarget,
          x: event.clientX,
          y: event.clientY,
          started: false,
        };
      },
      onPointerMove(event: PointerEvent<HTMLDivElement>) {
        const p = pointer.current;
        if (!p || event.pointerId !== p.id) return;
        if (!p.started) {
          if (Math.hypot(event.clientX - p.x, event.clientY - p.y) < 5) return;
          p.started = true;
          begin(p.el);
        }
        if (preview.current)
          preview.current.style.transform =
            "translate(" + (event.clientX + 12) + "px," + (event.clientY + 12) + "px)";
        setHover(targetAt(event.clientX, event.clientY));
      },
      onPointerUp(event: PointerEvent<HTMLDivElement>) {
        if (pointer.current?.id !== event.pointerId) return;
        if (pointer.current.started) finish(event.clientX, event.clientY);
        else pointer.current = null;
      },
      onClickCapture(event: MouseEvent<HTMLDivElement>) {
        if ("key" in origin && event.detail > 0 && dragged.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      onPointerCancel(event: PointerEvent<HTMLDivElement>) {
        if (pointer.current?.id === event.pointerId) reset();
      },
      onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
        if (pointer.current?.id === event.pointerId) reset();
      },
      onDragStartCapture(event: DragEvent<HTMLDivElement>) {
        if (!enabled || pointer.current || (event.target as Element).closest(".todayPickerRemoveButton")) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-life-launcher-picker", "internal");
        begin(event.currentTarget);
      },
      onDragEndCapture: reset,
    };
  }
  function marker(index: number) {
    if (hover !== index || !carry) return undefined;
    if (index >= items.length) return "fill";
    return "index" in carry.origin && carry.origin.index < index ? "after" : "before";
  }

  return {
    source,
    marker,
    carry,
    preview,
    destination: {
      ref: destination,
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!carry) return;
        event.preventDefault();
        setHover(targetAt(event.clientX, event.clientY));
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(null);
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!carry) return;
        event.preventDefault();
        finish(event.clientX, event.clientY);
      },
    },
  };
}
