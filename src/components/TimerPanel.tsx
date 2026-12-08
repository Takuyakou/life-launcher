import type { PointerEventHandler, ReactNode, Ref } from "react";
import { AnimatePresence, motion } from "motion/react";
import { springSnappy } from "../motion";
import { timerClockText, timerPercent, useTimerNow } from "../app/timerClockStore";
import type { ActiveTimer } from "../app/dashboardTypes";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";
import { probeRender } from "../app/renderProbe";

export type TimerPanelVariant = "sidebar" | "mini";
export type TimerPanelState = "waiting" | "running" | "paused" | "complete";

type TimerPanelProps = {
  variant: TimerPanelVariant;
  label: string;
  actionText?: string;
  status: string;
  state: TimerPanelState;
  clock: string;
  /** V165 PR 2.7: while a timer runs this panel draws the live clock itself. */
  activeTimer?: ActiveTimer | null;
  progressPercent?: number | null;
  active: boolean;
  paused: boolean;
  onPause: () => void;
  onFinish: () => void;
  onExpand?: () => void;
  /** P10-07: idle only — the mini-window button in the expand slot. */
  onMini?: () => void;
  miniDisabled?: boolean;
  expandButtonRef?: Ref<HTMLButtonElement>;
  waitingContent?: ReactNode;
  identity?: ReactNode;
  /** P10-14e N1: the Project colour for the mini window's left edge. */
  projectColorId?: string | null;
  clockAdjustable?: boolean;
  clockDragging?: boolean;
  /** V165 PR 2.6: the waiting clock itself opens a same-position minute input. */
  clockEditing?: boolean;
  clockEditContent?: ReactNode;
  onClockActivate?: () => void;
  onClockPointerCancel?: PointerEventHandler<HTMLDivElement>;
  onClockPointerDown?: PointerEventHandler<HTMLDivElement>;
  onClockPointerMove?: PointerEventHandler<HTMLDivElement>;
  onClockPointerUp?: PointerEventHandler<HTMLDivElement>;
  /**
   * V165 PR 3.8: the idle mini shows the Do Now step in the running layout (Project + quiet clock
   * on top, the step + a start button below), so starting does not move anything.
   */
  idleDoNow?: {
    identity: ReactNode;
    projectColorId: string | null;
    actionText: string;
    clock: string;
    startLabel: string;
    startDescription: string;
    onStart: () => void;
  } | null;
  /** V165 PR 3.8: the idle mini's quiet line when there is no step to show. */
  idleHint?: string;
};

/**
 * P10-07 (D37): the idle minutes roll digit by digit when the value changes.
 * Only the idle, adjustable clock uses this; running clocks (mm:ss) stay plain text.
 */
function RollingClock({ clock }: { clock: string }) {
  const match = clock.match(/^(\d+)(.*)$/);
  if (!match) return <>{clock}</>;
  const [, digits, suffix] = match;
  if (digits === undefined) return <>{clock}</>;
  return (
    <span className="timerClockRolling">
      {Array.from(digits).map((digit, index) => (
        <span className="timerClockDigit" key={`${index}-${digits.length}`}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "-100%", opacity: 0 }}
              initial={{ y: "100%", opacity: 0 }}
              key={digit + "-" + index}
              transition={springSnappy}
            >
              {digit}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
      <span className="timerClockUnit">{suffix}</span>
    </span>
  );
}

export function TimerPanel({
  variant,
  label,
  actionText,
  status,
  state,
  clock,
  activeTimer = null,
  progressPercent = null,
  active,
  paused,
  onPause,
  onFinish,
  onExpand,
  onMini,
  miniDisabled = false,
  expandButtonRef,
  waitingContent,
  identity,
  projectColorId,
  clockAdjustable = false,
  clockDragging = false,
  clockEditing = false,
  clockEditContent,
  onClockActivate,
  onClockPointerCancel,
  onClockPointerDown,
  onClockPointerMove,
  onClockPointerUp,
  idleDoNow = null,
  idleHint = "開始ボタンから計測できます",
}: TimerPanelProps) {
  probeRender("TimerPanel");
  // V165 PR 2.7: subscribe here instead of in App, so a tick only redraws this panel.
  const now = useTimerNow();
  const liveClock = activeTimer ? timerClockText(activeTimer, now, clock) : clock;
  const liveProgressPercent = activeTimer ? timerPercent(activeTimer, now) : progressPercent;
  // The idle mini is only a heading, a badge and a hint: no second "waiting" word, no clock.
  const idleMini = variant === "mini" && !active;
  const stateClass =
    state === "complete"
      ? "uiPill uiPill--complete timerStateBadge timerStateBadge--complete"
      : state === "paused"
        ? "uiPill uiPill--paused timerStateBadge timerStateBadge--paused"
        : state === "running"
          ? "uiPill uiPill--running timerStateBadge timerStateBadge--running"
          : "uiPill timerStateBadge";

  /**
   * P10-14e N1 (Mini-C): the mini window is two rows. The top row keeps the Project name
   * and the clock, the bottom row the action and the icon buttons. The left edge carries
   * the Project colour (the frame colour when there is no Project or the timer is idle).
   */
  if (variant === "mini") {
    const displayClock = state === "complete" ? "00:00" : liveClock;
    const idleStep = idleMini ? idleDoNow : null;

    return (
      <section
        className={[
          "timerPanel timerPanel--mini",
          active ? "timerPanel--active" : "",
          idleMini && !idleStep ? "timerPanel--idle" : "",
          idleStep ? "timerPanel--idleStep" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        data-project-color={(idleStep ? idleStep.projectColorId : projectColorId) ?? undefined}
        onPointerDownCapture={() => window.getSelection()?.removeAllRanges()}
      >
        {!idleMini && liveProgressPercent !== null && (
          <div className="timerProgress timerProgress--mini" aria-hidden="true">
            <span style={{ width: `${liveProgressPercent ?? 0}%` }} />
          </div>
        )}
        {idleStep ? (
          <>
            <div className="miniRow miniRow--top">
              <span className="miniProjectLine">{idleStep.identity}</span>
              <div className="timerClock timerClock--idle" aria-hidden="true">
                {idleStep.clock}
              </div>
              <span className={`${stateClass} visuallyHidden`}>{status}</span>
            </div>
            <div className="miniRow miniRow--bottom">
              <strong className="timerActionText" {...tip(idleStep.actionText, { overflow: true })}>
                {idleStep.actionText}
              </strong>
              <div className="timerControls">
                <button
                  aria-label={idleStep.startDescription}
                  className="miniStartButton"
                  onClick={idleStep.onStart}
                  {...tip(idleStep.startDescription)}
                  type="button"
                >
                  <UiIcon name="play" size={12} />
                  {idleStep.startLabel}
                </button>
                {onExpand && (
                  <button
                    aria-label="タイマーを大きく表示"
                    className="miniIconButton miniIconButton--expand"
                    onClick={onExpand}
                    {...tip("タイマーを大きく表示")}
                    type="button"
                  >
                    <UiIcon name="maximize" size={16} />
                  </button>
                )}
              </div>
            </div>
          </>
        ) : idleMini ? (
          <>
            <div className="miniRow miniRow--top">
              <span className="miniIdleHead">
                <span className="miniTimerTitle">タイマー</span>
                <span className={stateClass}>{status}</span>
              </span>
            </div>
            <div className="miniRow miniRow--bottom">
              <span className="miniQuietText">{idleHint}</span>
              {onExpand && (
                <button
                  aria-label="タイマーを大きく表示"
                  className="miniIconButton miniIconButton--expand"
                  onClick={onExpand}
                  {...tip("タイマーを大きく表示")}
                  type="button"
                >
                  <UiIcon name="maximize" size={16} />
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="miniRow miniRow--top">
              <span className="miniProjectLine">
                {identity ?? <span className="miniProjectLineFallback">{label}</span>}
              </span>
              <div
                aria-label={clockAdjustable ? clock : undefined}
                className={[
                  "timerClock",
                  paused ? "timerClock--paused" : "",
                  clockAdjustable ? "timerClock--adjustable" : "",
                  clockDragging ? "timerClock--dragging" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onPointerCancel={onClockPointerCancel}
                onPointerDown={onClockPointerDown}
                onPointerMove={onClockPointerMove}
                onPointerUp={onClockPointerUp}
                {...tip(clockAdjustable ? "上下にドラッグして分数を変更" : undefined)}
              >
                {clockAdjustable ? (
                  <span aria-hidden="true">
                    <RollingClock clock={displayClock} />
                  </span>
                ) : (
                  displayClock
                )}
              </div>
              <span className={`${stateClass} visuallyHidden`}>{status}</span>
            </div>
            <div className="miniRow miniRow--bottom">
              <strong className="timerActionText" {...tip(actionText ?? label, { overflow: true })}>
                {actionText ?? label}
              </strong>
              <div className="timerControls">
                <button
                  aria-label={paused ? "再開" : "一時停止"}
                  className="miniIconButton"
                  onClick={onPause}
                  {...tip(paused ? "再開" : "一時停止")}
                  type="button"
                >
                  <UiIcon name={paused ? "play" : "pause"} size={16} />
                </button>
                <button
                  aria-label="終了"
                  className="miniIconButton miniIconButton--finish"
                  onClick={onFinish}
                  {...tip("終了")}
                  type="button"
                >
                  <UiIcon name="stop" size={16} />
                </button>
                {onExpand && (
                  <button
                    aria-label="タイマーを大きく表示"
                    className="miniIconButton"
                    onClick={onExpand}
                    ref={expandButtonRef}
                    {...tip("タイマーを大きく表示")}
                    type="button"
                  >
                    <UiIcon name="maximize" size={16} />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    );
  }

  return (
    <section
      className={[
        variant === "sidebar" ? "timerDock timerPanel" : "timerPanel timerPanel--mini",
        active ? "timerPanel--active" : "",
        idleMini ? "timerPanel--idle" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onContextMenu={
        variant === "sidebar"
          ? (event) => {
              event.preventDefault();
              event.stopPropagation();
            }
          : undefined
      }
      onPointerDownCapture={() => window.getSelection()?.removeAllRanges()}
    >
      <div className="timerMeta">
        {variant === "sidebar" ? (
          <div className="timerMetaTop">
            <span>Timer</span>
            {active && onExpand ? (
              <button
                aria-label="タイマーを大きく表示"
                className="timerExpandButton"
                onClick={onExpand}
                ref={expandButtonRef}
                {...tip("タイマーを大きく表示")}
                type="button"
              >
                <UiIcon name="maximize" size={16} />
              </button>
            ) : !active && onMini ? (
              <button
                aria-label="ミニタイマーにする"
                className="timerExpandButton"
                disabled={miniDisabled}
                onClick={onMini}
                {...tip("ミニタイマーにする")}
                type="button"
              >
                <UiIcon name="miniMode" size={16} />
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <span>タイマー</span>
            {active && onExpand && (
              <button
                aria-label="タイマーを大きく表示"
                className="timerExpandButton"
                onClick={onExpand}
                ref={expandButtonRef}
                {...tip("タイマーを大きく表示")}
                type="button"
              >
                <UiIcon name="maximize" size={16} />
              </button>
            )}
          </>
        )}
        {identity}
        {!idleMini && (actionText ?? (identity ? undefined : label)) !== undefined && (
          <strong className="timerActionText" {...tip(actionText ?? label, { overflow: true })}>
            {actionText ?? label}
          </strong>
        )}
      </div>
      <div className="timerStateRow">
        <span className={stateClass}>{status}</span>
      </div>
      {!idleMini && (
        <div
          aria-label={clockAdjustable && !clockEditing ? "通常タイマーの分数を編集" : undefined}
          className={[
            "timerClock",
            paused ? "timerClock--paused" : "",
            clockAdjustable ? "timerClock--adjustable" : "",
            clockDragging ? "timerClock--dragging" : "",
            clockEditing ? "timerClock--editing" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={clockAdjustable && !clockEditing ? onClockActivate : undefined}
          onKeyDown={
            clockAdjustable && !clockEditing
              ? (event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onClockActivate?.();
                }
              : undefined
          }
          onPointerCancel={clockEditing ? undefined : onClockPointerCancel}
          onPointerDown={clockEditing ? undefined : onClockPointerDown}
          onPointerMove={clockEditing ? undefined : onClockPointerMove}
          onPointerUp={clockEditing ? undefined : onClockPointerUp}
          role={clockAdjustable && !clockEditing ? "button" : undefined}
          tabIndex={clockAdjustable && !clockEditing ? 0 : undefined}
          {...tip(clockAdjustable && !clockEditing
              ? "上下にドラッグして分数を変更。クリックで入力"
              : clockAdjustable
                ? "分数を入力して Enter で決定"
                : undefined)}
        >
          {clockEditing && clockEditContent ? (
            clockEditContent
          ) : clockAdjustable ? (
            <span aria-hidden="true">
              <RollingClock clock={liveClock} />
            </span>
          ) : (
            liveClock
          )}
        </div>
      )}
      {!idleMini && variant === "sidebar" && liveProgressPercent !== null && (
        <div className="timerProgress" aria-hidden="true">
          <span style={{ width: `${liveProgressPercent ?? 0}%` }} />
        </div>
      )}
      {active ? (
        <div className="timerControls">
          <button className="secondaryButton" onClick={onPause} type="button">
            <UiIcon name={paused ? "play" : "pause"} size={16} /> {paused ? "再開" : "一時停止"}
          </button>
          <button
            className="secondaryButton secondaryButton--finish"
            onClick={onFinish}
            type="button"
          >
            <UiIcon name="stop" size={16} /> 終了
          </button>
        </div>
      ) : (
        (waitingContent ?? <span className="miniQuietText">開始ボタンから計測できます</span>)
      )}
    </section>
  );
}
