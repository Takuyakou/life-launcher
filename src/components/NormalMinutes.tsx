import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RollingClock } from "./TimerPanel";
import type { MinuteOwner } from "../normalMinutes";
import { tip } from "../tooltip/tooltip";
import { UiIcon } from "./UiIcon";
import { capturePointer } from "../app/pointerCapture";

type Props = {
  owner: MinuteOwner;
  save: (owner: MinuteOwner, value: number) => Promise<boolean>;
  start: (owner: MinuteOwner) => void;
};

const clamp = (value: number) => Math.max(1, Math.min(240, Math.round(value)));

export function NormalMinutes({ owner, save, start }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [draft, display] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const adjust = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!typing && restoreFocus.current) {
      restoreFocus.current = false;
      adjust.current?.focus({ preventScroll: true });
    }
  }, [typing]);
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const edit = useRef<{ owner: MinuteOwner; text: string } | null>(null);
  const drag = useRef<{ id: number; y: number; value: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);
  const timer = useRef<number>();
  const hintTimer = useRef<number>();
  const saving = useRef<Promise<boolean> | null>(null);
  const starting = useRef(false);
  const lastWheel = useRef(-Infinity);
  const latest = useRef({ owner, save, start });
  latest.current = { owner, save, start };
  const value = draft ?? String(owner.minutes);
  const destination = (edit.current?.owner ?? owner).individual ? "この一手だけ" : "全体の既定値";

  function cancel() {
    window.clearTimeout(timer.current);
    if (drag.current) skipClick.current = true;
    drag.current = null;
    edit.current = null;
    setTyping(false);
    display(null);
  }

  function commit() {
    const current = edit.current;
    if (!current) return saving.current ?? Promise.resolve(true);
    cancel();
    if (!current.text.trim() || !Number.isFinite(Number(current.text)))
      return Promise.resolve(false);
    const minutes = clamp(Number(current.text));
    if (minutes === current.owner.minutes) return Promise.resolve(true);
    setBusy(true);
    // v2.0.1 R2 (敵対的レビュー H-17): a save that throws counts as not saved, the control is
    // always given back, and the save is finished as soon as it is answered (the 1 second hint
    // only shows where it went; it no longer keeps 開始 waiting on an old answer).
    const pending = latest.current
      .save(current.owner, minutes)
      .catch(() => false)
      .finally(() => {
        setBusy(false);
        if (saving.current === pending) saving.current = null;
      });
    saving.current = pending;
    void pending.then((saved) => {
      window.clearTimeout(hintTimer.current);
      if (!saved) {
        setHint(false);
        return;
      }
      setHint(true);
      hintTimer.current = window.setTimeout(() => setHint(false), 1000);
    });
    return pending;
  }

  function change(text: string, deferred = false) {
    window.clearTimeout(timer.current);
    edit.current = { owner: edit.current?.owner ?? latest.current.owner, text };
    display(text);
    if (deferred) timer.current = window.setTimeout(commit, 250);
  }

  function step(delta: number) {
    const base = Number(edit.current?.text ?? latest.current.owner.minutes);
    // Direct input remains a draft until Enter or blur. Escape must still
    // work after a pause between arrow presses.
    change(String(clamp(base + delta)), !typing);
  }

  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const element = host.current!;
    const wheel = (event: WheelEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX) ||
        !(event.target instanceof Element && event.target.closest(".minuteValue"))
      )
        return;
      event.preventDefault();
      if (
        element.dataset.busy === "true" ||
        drag.current ||
        event.timeStamp - lastWheel.current < 70
      )
        return;
      lastWheel.current = event.timeStamp;
      stepRef.current(event.deltaY < 0 ? 5 : -5);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && edit.current && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        restoreFocus.current = document.activeElement === element.querySelector("input");
        cancel();
      }
    };
    const blur = () => {
      if (drag.current) cancel();
    };
    element.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", blur);
    return () => {
      element.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", blur);
      window.clearTimeout(timer.current);
      window.clearTimeout(hintTimer.current);
    };
  }, []);

  return (
    <div className="normalMinutes" ref={host} data-busy={busy} aria-busy={busy}>
      <div
        className="minuteValue timerClock"
        onKeyDown={(event) => {
          if (
            event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey ||
            (!typing && !event.shiftKey)
          ) return;
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            if (!busy) step((event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 5 : 1));
          }
        }}
      >
        {typing ? (
          <input
            autoFocus
            type="number"
            min="1"
            max="240"
            step="any"
            inputMode="numeric"
            autoComplete="off"
            aria-label={"通常タイマーの分数を入力（" + destination + "）"}
            value={value}
            onFocus={(event) => event.target.select()}
            onChange={(event) => change(event.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                restoreFocus.current = true;
                void commit();
              }
            }}
          />
        ) : (
          <button
            type="button"
            aria-disabled={busy}
            ref={adjust}
            className="minuteAdjust"
            aria-label="通常タイマーの分数を編集"
            aria-description={value + "分、1〜240分、" + destination}
            {...tip(destination + "。上下ドラッグで1分、ホイール・Shift＋上下で5分、Enter・クリックで入力")}
            onPointerDown={(event) => {
              if (busy || event.button !== 0 || !event.isPrimary) return;
              skipClick.current = false;
              window.clearTimeout(timer.current);
              capturePointer(event.currentTarget, event.pointerId);
              drag.current = {
                id: event.pointerId,
                y: event.clientY,
                value: Number(value),
                moved: false,
              };
              change(value);
            }}
            onPointerMove={(event) => {
              const d = drag.current;
              if (!d || d.id !== event.pointerId) return;
              const delta = Math.trunc((d.y - event.clientY) / 8);
              if (delta !== 0) d.moved = true;
              if (d.moved) change(String(clamp(d.value + delta)));
            }}
            onPointerUp={(event) => {
              const d = drag.current;
              if (!d || d.id !== event.pointerId) return;
              drag.current = null;
              if (d.moved) {
                skipClick.current = true;
                void commit();
              }
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={() => {
              if (drag.current) cancel();
            }}
            onClick={(event) => {
              if (busy || (skipClick.current && event.detail)) return;
              change(value);
              setTyping(true);
            }}
          >
            <RollingClock clock={value + "分"} />
          </button>
        )}
      </div>
      <button
        className="doNowStartSecondary"
        type="button"
        aria-label={"通常タイマー" + value + "分で開始"}
        {...tip("通常タイマーで開始")}
        onPointerDown={(event) => {
          if (edit.current) event.preventDefault();
        }}
        onClick={async () => {
          if (starting.current) return;
          starting.current = true;
          const original = edit.current?.owner ?? owner;
          const minutes = clamp(Number(edit.current?.text ?? value));
          try {
            if (await commit()) latest.current.start({ ...original, minutes });
          } finally {
            starting.current = false;
          }
        }}
      >
        <UiIcon name="play" size={16} />
      </button>
      <small className="minuteOwner" data-visible={hint || busy || draft !== null}>
        {destination}
      </small>
    </div>
  );
}
