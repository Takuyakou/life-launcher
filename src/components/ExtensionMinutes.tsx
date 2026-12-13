import { useEffect, useRef, useState } from "react";
import { tip } from "../tooltip/tooltip";
import { capturePointer, releasePointer } from "../app/pointerCapture";

const presets = [5, 10, 15, 25];
const limit = (value: number) => String(Math.max(1, Math.min(240, value)));

export function ExtensionMinutes({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const original = useRef(value);
  const valid = /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 240;
  const custom = !presets.includes(Number(value)) || !valid;
  const drag = useRef<{ id: number; y: number; start: string; moved: boolean } | null>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  useEffect(() => {
    const field = input.current!;
    let last = -Infinity;
    const wheel = (event: WheelEvent) => {
      if (
        field.disabled ||
        drag.current ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      )
        return;
      event.preventDefault();
      if (event.timeStamp - last < 80) return;
      last = event.timeStamp;
      const next = limit((Number(latest.current.value) || 0) + (event.deltaY < 0 ? 5 : -5));
      latest.current.onChange(next);
      if (document.activeElement !== field) original.current = next;
    };
    const cancel = () => {
      const current = drag.current;
      if (!current) return;
      drag.current = null;
      setDragging(false);
      latest.current.onChange(current.start);
      if (field.hasPointerCapture(current.id)) releasePointer(field, current.id);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      if (!drag.current && document.activeElement !== field) return;
      event.preventDefault();
      event.stopPropagation();
      if (drag.current) cancel();
      else {
        latest.current.onChange(original.current);
        field.blur();
      }
    };
    field.addEventListener("wheel", wheel, { passive: false });
    field.addEventListener("lostpointercapture", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
    return () => {
      field.removeEventListener("wheel", wheel);
      field.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape, true);
    };
  }, []);

  return (
    <div className="timerCompleteExtendRow" role="group" aria-label="延長時間">
      <span className="timerCompleteExtendLabel">延長時間</span>
      <div className="extensionChoices">
        {presets.map((n) => (
          <button
            type="button"
            key={n}
            aria-pressed={valid && Number(value) === n}
            disabled={disabled}
            onClick={() => onChange(String(n))}
          >
            {n}分
          </button>
        ))}
        <label data-active={custom || editing}>
          <input
            autoComplete="off"
            ref={input}
            type="text"
            role="spinbutton"
            inputMode="numeric"
            aria-label="延長タイマー分数"
            aria-valuemin={1}
            aria-valuemax={240}
            aria-valuenow={valid ? Number(value) : undefined}
            aria-invalid={!valid}
            disabled={disabled}
            placeholder="指定"
            {...tip("クリックで入力、上下ドラッグで1分、ホイールで5分ずつ変更（1〜240分）")}
            value={editing || dragging || custom ? value : ""}
            onFocus={(event) => {
              original.current = value;
              setEditing(true);
              const field = event.currentTarget;
              queueMicrotask(() => field.select());
            }}
            onBlur={() => setEditing(false)}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter") {
                event.preventDefault();
                if (valid) event.currentTarget.blur();
              }
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                onChange(
                  limit(
                    (Number(value) || 0) +
                      (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 5 : 1),
                  ),
                );
              }
            }}
            onPointerDown={(event) => {
              if (editing || event.button !== 0 || !event.isPrimary) return;
              event.preventDefault();
              capturePointer(event.currentTarget, event.pointerId);
              drag.current = { id: event.pointerId, y: event.clientY, start: value, moved: false };
            }}
            onPointerMove={(event) => {
              const current = drag.current;
              if (current?.id !== event.pointerId) return;
              const delta = Math.trunc(Math.round(current.y - event.clientY) / 8);
              if (delta) {
                current.moved = true;
                setDragging(true);
              }
              if (current.moved) onChange(limit((Number(current.start) || 0) + delta));
            }}
            onPointerUp={(event) => {
              const current = drag.current;
              if (current?.id !== event.pointerId) return;
              drag.current = null;
              setDragging(false);
              if (!current.moved) event.currentTarget.focus();
            }}
          />
          {custom && !editing && valid && <span>分</span>}
        </label>
      </div>
      {!valid && <small role="alert">1〜240の整数を入力してください。</small>}
    </div>
  );
}
