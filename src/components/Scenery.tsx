import { memo, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { ExitPresence } from "./ExitPresence";
import { setDisplay, useLandscape, useHiddenWindow } from "../useLandscape";
import { periods, sceneryNames, type Display } from "../scenery";
import { drawLandscape } from "../landscape";
import { tip } from "../tooltip/tooltip";
import { UiIcon } from "./UiIcon";

function Canvas({ scene, time, small = false }: { scene: number; time: number; small?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    if (scene !== 3) {
      drawLandscape(canvas, scene, time);
      return;
    }
    // v2.0.1 R2 (敵対的レビュー L-15): 「無地」 leaves no picture behind from the scene before.
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  }, [scene, time]);
  return (
    <canvas aria-hidden="true" ref={ref} width={small ? 168 : 1400} height={small ? 72 : 600} />
  );
}

export const Landscape = memo(function Landscape() {
  const {
    settings: { scene, moving },
    time,
  } = useLandscape();
  const paused = useHiddenWindow();
  if (scene === 3) return null;
  const starry = scene === 2 || time === 0 || time >= 5;
  return (
    <div
      aria-hidden="true"
      className="landscape"
      data-sky={time}
      data-scene={scene}
      data-moving={moving && !paused}
    >
      <Canvas scene={scene} time={time} />
      {starry ? (
        <i className="skyLights" />
      ) : (
        <svg viewBox="0 0 100 30" className="birds">
          <path d="M2 10q6 -2 10 2q4 -4 10 -2 M40 18q4 -1 7 2q3 -3 7 -2 M72 4q4 -1 7 2q3 -3 7 -2" />
        </svg>
      )}
      {scene === 1 && <i className="glint" />}
    </div>
  );
});

export function SceneryControls({ warn }: { warn: () => void }) {
  const { settings, time } = useLandscape();
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const change = (patch: Partial<Display>) => {
    if (!setDisplay(patch)) warn();
  };
  useLayoutEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (e: Event) => {
      if (!host.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing) {
        e.stopPropagation();
        e.preventDefault();
        close();
        button.current?.focus();
      }
    };
    const modal = new MutationObserver(() => {
      if (document.querySelector(".modalBackdrop,.expandedTimerBackdrop,.contextMenu")) close();
    });
    modal.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    window.addEventListener("blur", close);
    panel.current
      ?.querySelector<HTMLButtonElement>("button[aria-pressed=true]")
      ?.focus({ preventScroll: true });
    return () => {
      modal.disconnect();
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("blur", close);
    };
  }, [open]);
  return (
    <div className="sceneryControls" ref={host}>
      <button
        className="focusSwitch"
        type="button"
        role="switch"
        aria-label="集中モード"
        aria-checked={settings.focus}
        {...tip("集中モード" + (settings.focus ? " オン" : " オフ") + "　作業中は周囲を暗くします")}
        onClick={() => change({ focus: !settings.focus })}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5" />
          <circle cx="10" cy="10" r="4" />
        </svg>
        <span>集中モード</span>
      </button>
      <button
        type="button"
        ref={button}
        className="sceneChip"
        aria-expanded={open}
        aria-label={"景色を選ぶ　" + sceneryNames[settings.scene] + "・" + periods[time]}
        onClick={() => setOpen(!open)}
      >
        <Canvas scene={settings.scene} time={time} small />
        <span>
          {sceneryNames[settings.scene]} ・ {periods[time]}
        </span>
        <UiIcon name="chevronDown" size={12} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <ExitPresence key="scenery">
            {(_, exitProps) => (
              <div className="scenePanel" ref={panel} role="group" aria-label="背景の設定" {...exitProps}>
                <strong>景色</strong>
                <div className="sceneChoices">
                  {sceneryNames.map((name, i) => (
                    <button
                      type="button"
                      key={name}
                      aria-pressed={settings.scene === i}
                      onClick={() => change({ scene: i, randomScene: false })}
                    >
                      <Canvas scene={i} time={time} small />
                      {name}
                    </button>
                  ))}
                </div>
                <strong>時間帯</strong>
                <div className="timeChoices">
                  {periods.map((name, i) => (
                    <button
                      type="button"
                      key={name}
                      aria-pressed={settings.period === i}
                      onClick={() => change({ period: i })}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-pressed={settings.period === -1}
                  onClick={() => change({ period: -1 })}
                >
                  <UiIcon name="clock" size={16} /> 現在時刻に合わせる
                </button>
                <button
                  type="button"
                  className="sceneSwitch"
                  role="switch"
                  aria-checked={settings.moving}
                  onClick={() => change({ moving: !settings.moving })}
                >
                  <i aria-hidden="true" />背景の動き
                </button>
                <button
                  type="button"
                  className="sceneSwitch"
                  role="switch"
                  aria-checked={settings.randomScene}
                  {...tip("起動時と時間帯の切り替わりに、山・海・宇宙から選びます")}
                  onClick={() => change({ randomScene: !settings.randomScene })}
                >
                  <i aria-hidden="true" />景色をランダムにする
                </button>
                {settings.moving && (
                  <small className={settings.scene === 3 ? "" : "reduceHint"}>
                    {settings.scene === 3 ? "無地では停止" : "端末の設定で停止中"}
                  </small>
                )}
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
    </div>
  );
}
