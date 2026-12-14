import { memo, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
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

type Frame = { scene: number; time: number; id: number };
const fadeMs = 750;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribeMotion(notify: () => void) {
  reducedMotion.addEventListener("change", notify);
  return () => reducedMotion.removeEventListener("change", notify);
}

// Keep the visible composite under the incoming picture, even during quick changes.
// Once a frame is opaque it covers every older frame, so we can release those canvases.
function Pictures({ scene, time, fade, small = false }: {
  scene: number;
  time: number;
  fade: boolean;
  small?: boolean;
}) {
  const [frames, setFrames] = useState<Frame[]>([{ scene, time, id: 0 }]);
  const incoming = useRef<HTMLSpanElement>(null);
  const last = frames[frames.length - 1]!;
  if (scene !== last.scene || time !== last.time) {
    const next = { scene, time, id: last.id + 1 };
    setFrames(fade ? [...frames, next] : [next]);
  } else if (!fade && frames.length > 1) {
    setFrames([last]);
  }
  const blending = frames.length > 1;
  useLayoutEffect(() => {
    if (!incoming.current) return;
    if (!blending) {
      // Motion may have been disabled in the middle of a fade.
      for (const animation of incoming.current.getAnimations()) animation.finish();
      return;
    }
    const animation = incoming.current.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: fadeMs, easing: "ease",
    });
    animation.onfinish = () => setFrames(current =>
      current[0]!.id < last.id ? current.filter(frame => frame.id >= last.id) : current
    );
    // Do not cancel on the next choice: this frame is still visible beneath it.
  }, [last.id, blending]);
  const layers = frames.map(({ scene, time, id }) => (
    <span className="landscapeFrame" key={id} ref={id === last.id ? incoming : null}>
      <Canvas scene={scene} time={time} small={small} />
      {!small && (time === 0 || time >= 5 ? (
        <i className="skyLights" />
      ) : (
        <svg viewBox="0 0 100 30" className="birds">
          <path d="M2 10q6 -2 10 2q4 -4 10 -2 M40 18q4 -1 7 2q3 -3 7 -2 M72 4q4 -1 7 2q3 -3 7 -2" />
        </svg>
      ))}
      {!small && scene === 1 && <i className="glint" />}
    </span>
  ));
  return small ? <span className="scenePreview" aria-hidden="true">{layers}</span> : layers;
}

function useSceneTransition(moving: boolean) {
  const paused = useHiddenWindow();
  const reduced = useSyncExternalStore(subscribeMotion, () => reducedMotion.matches);
  return { paused, fade: moving && !paused && !reduced };
}

/** Still backgrounds in Records. Respect the user's plain background choice. */
export function RecordLandscape({ weekly = false }: { weekly?: boolean }) {
  const { settings } = useLandscape();
  if (settings.scene === 3) return null;
  return <Canvas scene={weekly ? 2 : 0} time={weekly ? 5 : 4} />;
}

export const Landscape = memo(function Landscape() {
  const {
    settings: { scene, moving },
    time,
  } = useLandscape();
  const { paused, fade } = useSceneTransition(moving);
  return (
    <AnimatePresence initial={false}>
      {scene !== 3 && (
        <motion.div
          key="picture"
          aria-hidden="true"
          className="landscape"
          data-sky={time}
          data-scene={scene}
          data-moving={moving && !paused}
          initial={{ filter: "opacity(0)" }}
          animate={{ filter: "opacity(1)" }}
          exit={{ filter: "opacity(0)" }}
          transition={{ duration: fade ? fadeMs / 1000 : 0, ease: [0.25, 0.1, 0.25, 1] }}
        >
          <Pictures scene={scene} time={time} fade={fade} />
        </motion.div>
      )}
    </AnimatePresence>
  );
});

export function SceneryControls({ warn }: { warn: () => void }) {
  const { settings, time } = useLandscape();
  const { fade } = useSceneTransition(settings.moving);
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
        <Pictures scene={settings.scene} time={time} fade={fade} small />
        <span className="sceneName">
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
                      <Pictures scene={i} time={time} fade={fade} small />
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
                  {...tip("鳥や星、波の動きと景色の切り替え演出をオン・オフします")}
                  onClick={() => change({ moving: !settings.moving })}
                >
                  <i aria-hidden="true" />背景の動き
                </button>
                <button
                  type="button"
                  className="sceneSwitch"
                  role="switch"
                  aria-checked={settings.randomScene}
                  {...tip("起動時と時間帯の切り替わりに、山・海・街から選びます")}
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
