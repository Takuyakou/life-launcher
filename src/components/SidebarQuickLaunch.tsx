import type {
  Dispatch,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  RefObject,
  SetStateAction,
} from "react";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type {
  ActiveTimer,
  ContextMenuTarget,
  InternalButtonDrag,
  NumberInputDragField,
  SidebarDragPreview,
  SidebarGroupDragPreview,
  TimerCompletionPrompt,
} from "../app/dashboardTypes";
import { timerActionText } from "../app/miniWindow";
import { springCollapse, staggerMax, staggerStep } from "../motion";
import type { ShortcutRegistrationStatus } from "../tauri";
import type { AppConfig, LauncherAction, LauncherButton, LauncherProject } from "../types";
import { ProjectIdentity } from "./ProjectIdentity";
import { ShortcutBadge } from "./ShortcutBadge";
import { TimerPanel } from "./TimerPanel";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";
import { probeRender } from "../app/renderProbe";

// V164-A2: the sidebar (quick launch buttons, drag shadow and TimerPanel), moved out of App.tsx
// (same DOM, text and handlers).

export type SidebarQuickLaunchProps = {
  actions: {
    cancelNumberInputDrag: (event: PointerEvent<HTMLElement>) => void;
    cancelSidebarGroupPointerDrag: () => void;
    cancelSidebarPointerDrag: () => void;
    consumeTimerClockClickSuppression: () => boolean;
    finishActiveTimer: (timer: ActiveTimer) => void;
    finishNumberInputDrag: (event: PointerEvent<HTMLElement>) => void;
    finishSidebarGroupPointerDrag: (
      event: PointerEvent<HTMLButtonElement>,
      groupName: string,
    ) => void;
    finishSidebarPointerDrag: (
      event: PointerEvent<HTMLButtonElement>,
      button: LauncherButton,
    ) => void;
    openContextMenu: (
      target: ContextMenuTarget,
      x: number,
      y: number,
      opener?: HTMLElement | null,
    ) => void;
    openContextMenuFromKeyboard: (
      event: KeyboardEvent<HTMLElement>,
      target: ContextMenuTarget,
    ) => void;
    openButtonBuilder: (groupName?: string) => void;
    openDictionaryManually: () => Promise<void>;
    renderSidebarButtonIcon: (button: LauncherButton) => ReactNode;
    runActions: (id: string, actions: LauncherAction[]) => Promise<void>;
    saveDefaultTimerMinutes: (rawValue: string | number) => Promise<void>;
    setDefaultTimerDraft: Dispatch<SetStateAction<string>>;
    setExpandedTimerOpen: Dispatch<SetStateAction<boolean>>;
    startNumberInputDrag: (
      event: PointerEvent<HTMLElement>,
      field: NumberInputDragField,
      value: number,
    ) => void;
    startSidebarGroupPointerDrag: (
      event: PointerEvent<HTMLButtonElement>,
      groupName: string,
    ) => void;
    startSidebarPointerDrag: (
      event: PointerEvent<HTMLButtonElement>,
      drag: InternalButtonDrag,
    ) => void;
    toggleGroupCollapsed: (groupName: string) => void;
    toggleMiniMode: () => Promise<void>;
    togglePause: () => void;
    updateNumberInputDrag: (event: PointerEvent<HTMLElement>) => void;
    updateSidebarGroupPointerDrag: (event: PointerEvent<HTMLButtonElement>) => void;
    updateSidebarPointerDrag: (event: PointerEvent<HTMLButtonElement>) => void;
  };
  data: {
    activeTimer: ActiveTimer | null;
    activeTimerProject: LauncherProject | undefined;
    collapsedGroups: Record<string, boolean>;
    completionPrompt: TimerCompletionPrompt | null;
    config: AppConfig;
    defaultTimerDraft: string;
    miniTransitioning: boolean;
    numberInputDragging: NumberInputDragField | null;
    pendingActionId: string | null;
    shortcutRegistration: ShortcutRegistrationStatus | null;
    sidebarGroupPointerDrag: SidebarGroupDragPreview | null;
    sidebarPointerDrag: SidebarDragPreview | null;
    timerStatus: string;
    visibleGroups: Array<{ name: string; buttons: LauncherButton[] }>;
  };
  expandTimerButtonRef: RefObject<HTMLButtonElement>;
};

export function SidebarQuickLaunch({ actions, data, expandTimerButtonRef }: SidebarQuickLaunchProps) {
  probeRender("SidebarQuickLaunch");
  const {
    cancelNumberInputDrag,
    cancelSidebarGroupPointerDrag,
    cancelSidebarPointerDrag,
    consumeTimerClockClickSuppression,
    finishActiveTimer,
    finishNumberInputDrag,
    finishSidebarGroupPointerDrag,
    finishSidebarPointerDrag,
    openContextMenu,
    openContextMenuFromKeyboard,
    openButtonBuilder,
    openDictionaryManually,
    renderSidebarButtonIcon,
    runActions,
    saveDefaultTimerMinutes,
    setDefaultTimerDraft,
    setExpandedTimerOpen,
    startNumberInputDrag,
    startSidebarGroupPointerDrag,
    startSidebarPointerDrag,
    toggleGroupCollapsed,
    toggleMiniMode,
    togglePause,
    updateNumberInputDrag,
    updateSidebarGroupPointerDrag,
    updateSidebarPointerDrag,
  } = actions;
  const {
    activeTimer,
    activeTimerProject,
    collapsedGroups,
    completionPrompt,
    config,
    defaultTimerDraft,
    miniTransitioning,
    numberInputDragging,
    pendingActionId,
    shortcutRegistration,
    sidebarGroupPointerDrag,
    sidebarPointerDrag,
    timerStatus,
    visibleGroups: visibleSidebarButtonGroups,
  } = data;
  // V165 PR 2.6: the waiting "25分" is the main display and the way into the minute input. The
  // input replaces the digits in the same place, and a running timer always leaves it.
  const [clockEditing, setClockEditing] = useState(false);
  const defaultTimerMinutes = config.settings.defaultTimerMinutes;

  useEffect(() => {
    if (activeTimer) setClockEditing(false);
  }, [activeTimer]);

  const activateClockEdit = () => {
    // A vertical drag ends with a click in the same task; that click must not open the input.
    if (consumeTimerClockClickSuppression()) return;
    setClockEditing(true);
  };

  const commitClockEdit = () => {
    setClockEditing(false);
    void saveDefaultTimerMinutes(defaultTimerDraft);
  };

  const clockEditor = (
    <>
      <input
        aria-label="通常タイマーの分数"
        autoComplete="off"
        autoFocus
        inputMode="numeric"
        max={240}
        min={1}
        onBlur={commitClockEdit}
        onChange={(event) => setDefaultTimerDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            setDefaultTimerDraft(String(defaultTimerMinutes));
            setClockEditing(false);
          }
        }}
        type="number"
        value={defaultTimerDraft}
      />
      <span className="timerClockUnit">分</span>
    </>
  );
  return (
<aside
  className="sidebar"
  onContextMenu={(event) => {
    event.preventDefault();
    openContextMenu(
      { kind: "sidebar" },
      event.clientX,
      event.clientY,
      event.currentTarget,
    );
  }}
  onKeyDown={(event) => openContextMenuFromKeyboard(event, { kind: "sidebar" })}
  tabIndex={-1}
>
  <button
    className="launcherOpenButton"
    onClick={() => void openDictionaryManually()}
    type="button"
  >
    <span className="launcherOpenButtonLabel">
      <span aria-hidden="true" className="launcherOpenButtonIcon">
        <UiIcon name="grid" size={16} />
      </span>
      <span>辞書を開く</span>
    </span>
    {shortcutRegistration && (
      <ShortcutBadge
        label="辞書"
        shortcut={config?.settings.launcherHotkey}
        registered={shortcutRegistration.launcher}
      />
    )}
  </button>

  <div className="quickList app-scrollbar" aria-label="クイック起動">
    {visibleSidebarButtonGroups.length === 0 ? (
      <p className="quietText quietText--small">
        サイドバー表示の項目がありません。アプリ、ショートカット、URLをドラッグして追加できます。
      </p>
    ) : (
      visibleSidebarButtonGroups.map((group) => {
        const collapsed = collapsedGroups[group.name] ?? false;
        // P10-02: while a sidebar drag is in flight the open/close is instant (D33).
        const sidebarDragActive =
          sidebarPointerDrag !== null || sidebarGroupPointerDrag !== null;
        return (
          <section
            className={[
              "quickGroup",
              sidebarGroupPointerDrag?.group === group.name ? "quickGroup--dragging" : "",
              sidebarGroupPointerDrag?.targetGroupName === group.name
                ? sidebarGroupPointerDrag.placement === "after"
                  ? "quickGroup--drop-after"
                  : "quickGroup--drop-before"
                : "",
              sidebarPointerDrag?.targetGroupName === group.name &&
              !sidebarPointerDrag.targetButtonId
                ? "quickGroup--item-drop-target"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            data-sidebar-group-section={group.name}
            key={group.name}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              openContextMenu(
                { kind: "sidebar", groupName: group.name },
                event.clientX,
                event.clientY,
                event.currentTarget.querySelector<HTMLElement>(".quickGroupHeader"),
              );
            }}
          >
            <div className="quickGroupHeadingRow">
              <button
                aria-expanded={!collapsed}
                className="quickGroupHeader"
                data-sidebar-group-name={group.name}
                onClick={(event) => {
                  if (event.detail === 0) toggleGroupCollapsed(group.name);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  openContextMenu(
                    { kind: "sidebar", groupName: group.name },
                    event.clientX,
                    event.clientY,
                    event.currentTarget,
                  );
                }}
                onKeyDown={(event) =>
                  openContextMenuFromKeyboard(event, {
                    kind: "sidebar",
                    groupName: group.name,
                  })
                }
                onPointerCancel={cancelSidebarGroupPointerDrag}
                onLostPointerCapture={cancelSidebarGroupPointerDrag}
                onPointerDown={(event) => startSidebarGroupPointerDrag(event, group.name)}
                onPointerMove={updateSidebarGroupPointerDrag}
                onPointerUp={(event) => finishSidebarGroupPointerDrag(event, group.name)}
                type="button"
              >
                <UiIcon name={collapsed ? "chevronRight" : "chevronDown"} size={16} />
                <strong {...tip(group.name, { overflow: true })}>{group.name}</strong>
                <small>{group.buttons.length}</small>
              </button>
              {/* V165 PR 2.6: a sibling of the heading, never a button inside it. The heading keeps
                  its collapse / drag / context menu; this one only opens the builder for the group. */}
              <button
                aria-label={`${group.name}にボタンを追加`}
                className="quickGroupAddButton"
                onClick={(event) => {
                  event.stopPropagation();
                  openButtonBuilder(group.name);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onPointerDown={(event) => event.stopPropagation()}
                {...tip(`${group.name}にボタンを追加`)}
                type="button"
              >
                <UiIcon name="add" size={12} />
              </button>
            </div>
            <AnimatePresence initial={false}>
              {!collapsed && (
                <motion.div
                  animate={{
                    height: "auto",
                    opacity: 1,
                    transitionEnd: { overflow: "visible" },
                  }}
                  className="quickGroupItems"
                  data-sidebar-group-name={group.name}
                  exit={{ height: 0, opacity: 0, overflow: "hidden" }}
                  initial={{ height: 0, opacity: 0, overflow: "hidden" }}
                  key="items"
                  transition={sidebarDragActive ? { duration: 0 } : springCollapse}
                >
                  {group.buttons.length === 0 && (
                    <p className="quickGroupEmpty">見出しの ＋ からボタンを追加</p>
                  )}
                  {group.buttons.map((button, buttonIndex) => (
                    <motion.div
                      animate={{ opacity: 1, y: 0 }}
                      className={
                        sidebarPointerDrag?.id === button.id
                          ? "quickButtonDrag quickButtonDrag--dragging"
                          : "quickButtonDrag"
                      }
                      data-sidebar-button-id={button.id}
                      data-sidebar-group-name={group.name}
                      exit={sidebarDragActive ? { opacity: 1 } : { opacity: 0 }}
                      initial={sidebarDragActive ? false : { opacity: 0, y: -4 }}
                      key={button.id}
                      transition={
                        sidebarDragActive
                          ? { duration: 0 }
                          : {
                              delay: Math.min(buttonIndex * staggerStep, staggerMax),
                              duration: 0.12,
                            }
                      }
                    >
                    <button
                      className="quickButton"
                      onClick={(event) => {
                        if (event.detail === 0) void runActions(button.id, button.actions);
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        openContextMenu(
                          { kind: "button", button },
                          event.clientX,
                          event.clientY,
                          event.currentTarget,
                        );
                      }}
                      onKeyDown={(event) =>
                        openContextMenuFromKeyboard(event, { kind: "button", button })
                      }
                      onPointerCancel={cancelSidebarPointerDrag}
                      onLostPointerCapture={cancelSidebarPointerDrag}
                      onPointerDown={(event) =>
                        startSidebarPointerDrag(event, { id: button.id, group: group.name })
                      }
                      onPointerMove={updateSidebarPointerDrag}
                      onPointerUp={(event) => finishSidebarPointerDrag(event, button)}
                      type="button"
                    >
                      {pendingActionId === button.id ? (
                        <span className="quickIcon">
                          <span className="spinner spinner--small" />
                        </span>
                      ) : (
                        renderSidebarButtonIcon(button)
                      )}
                      <span {...tip(button.label, { overflow: true })}>{button.label}</span>
                    </button>
                    </motion.div>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        );
      })
    )}
  </div>

  {sidebarPointerDrag?.targetIndicator ? (
    <div
      aria-hidden="true"
      className="sidebarDropIndicator"
      style={{
        left: sidebarPointerDrag.targetIndicator.left,
        top: sidebarPointerDrag.targetIndicator.top,
        width: sidebarPointerDrag.targetIndicator.width,
      }}
    />
  ) : null}

  {sidebarPointerDrag
    ? (() => {
        const button = config.buttons.find((item) => item.id === sidebarPointerDrag.id);
        return button ? (
          <div
            aria-hidden="true"
            className="sidebarDragGhost"
            style={{
              height: sidebarPointerDrag.height,
              left: sidebarPointerDrag.pointerX - sidebarPointerDrag.offsetX,
              top: sidebarPointerDrag.pointerY - sidebarPointerDrag.offsetY,
              width: sidebarPointerDrag.width,
            }}
          >
            {renderSidebarButtonIcon(button)}
            <span>{button.label}</span>
          </div>
        ) : null;
      })()
    : null}
  {sidebarGroupPointerDrag ? (
    <div
      aria-hidden="true"
      className="sidebarGroupDragGhost"
      style={{
        height: sidebarGroupPointerDrag.height,
        left: sidebarGroupPointerDrag.pointerX - sidebarGroupPointerDrag.offsetX,
        top: sidebarGroupPointerDrag.pointerY - sidebarGroupPointerDrag.offsetY,
        width: sidebarGroupPointerDrag.width,
      }}
    >
      <UiIcon name="chevronDown" size={16} />
      <strong>{sidebarGroupPointerDrag.group}</strong>
    </div>
  ) : null}
  <TimerPanel
    active={Boolean(activeTimer)}
    activeTimer={activeTimer}
    expandButtonRef={expandTimerButtonRef}
    clock={
      String(
        Number.parseInt(defaultTimerDraft, 10) || config.settings.defaultTimerMinutes,
      ) + "分"
    }
    clockAdjustable={!activeTimer}
    clockDragging={numberInputDragging === "timer"}
    clockEditing={!activeTimer && clockEditing}
    clockEditContent={clockEditor}
    onClockActivate={activateClockEdit}
    identity={
      activeTimerProject ? (
        <ProjectIdentity
          colorId={activeTimerProject.colorId}
          iconId={activeTimerProject.iconId}
          compact
          name={activeTimerProject.name}
          projectId={activeTimerProject.id}
        />
      ) : undefined
    }
    actionText={activeTimer ? timerActionText(activeTimer) : undefined}
    label={activeTimer ? activeTimer.label : "通常タイマー"}
    onFinish={() => {
      if (activeTimer) finishActiveTimer(activeTimer);
    }}
    onExpand={() => setExpandedTimerOpen(true)}
    onClockPointerCancel={!activeTimer ? cancelNumberInputDrag : undefined}
    onClockPointerDown={
      !activeTimer
        ? (event) => startNumberInputDrag(event, "timer", config.settings.defaultTimerMinutes)
        : undefined
    }
    onClockPointerMove={!activeTimer ? updateNumberInputDrag : undefined}
    onClockPointerUp={!activeTimer ? finishNumberInputDrag : undefined}
    onPause={togglePause}
    paused={Boolean(activeTimer?.paused)}
    state={
      completionPrompt
        ? "complete"
        : activeTimer?.paused
          ? "paused"
          : activeTimer
            ? "running"
            : "waiting"
    }
    status={timerStatus}
    variant="sidebar"
    onMini={() => void toggleMiniMode()}
    miniDisabled={!config.settings.miniMode || miniTransitioning}
    waitingContent={
      <div className="timerPresetControls" aria-label="通常タイマーの分数の増減" role="group">
        <div className="timerPresetRow">
          <button
            className="timerPresetButton"
            onClick={() => void saveDefaultTimerMinutes(defaultTimerMinutes - 5)}
            type="button"
          >
            -5分
          </button>
          <button
            className="timerPresetButton"
            onClick={() => void saveDefaultTimerMinutes(defaultTimerMinutes + 5)}
            type="button"
          >
            +5分
          </button>
        </div>
      </div>
    }
  />
</aside>
  );
}
