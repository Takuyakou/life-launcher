import type {
  KeyboardEvent,
  PointerEvent,
  ReactNode,
} from "react";
import { useReorderMotion } from "../hooks/dnd/useReorderMotion";
import { AnimatePresence, motion } from "motion/react";
import type {
  ContextMenuTarget,
  InternalButtonDrag,
  SidebarDragPreview,
  SidebarGroupDragPreview,
} from "../app/dashboardTypes";
import { springCollapse, staggerMax, staggerStep } from "../motion";
import type { ShortcutRegistrationStatus } from "../tauri";
import type { AppConfig, LauncherAction, LauncherButton } from "../types";
import { ShortcutBadge } from "./ShortcutBadge";
import { UiIcon } from "./UiIcon";
import { EmptyHint } from "./EmptyState";
import { tip } from "../tooltip/tooltip";
import { probeRender } from "../app/renderProbe";

// V164-A2: the sidebar (quick launch buttons, drag shadow and TimerPanel), moved out of App.tsx
// (same DOM, text and handlers).

export type SidebarQuickLaunchProps = {
  actions: {
    cancelSidebarGroupPointerDrag: () => void;
    cancelSidebarPointerDrag: () => void;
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
    startSidebarGroupPointerDrag: (
      event: PointerEvent<HTMLButtonElement>,
      groupName: string,
    ) => void;
    startSidebarPointerDrag: (
      event: PointerEvent<HTMLButtonElement>,
      drag: InternalButtonDrag,
    ) => void;
    toggleGroupCollapsed: (groupName: string) => void;
    updateSidebarGroupPointerDrag: (event: PointerEvent<HTMLButtonElement>) => void;
    updateSidebarPointerDrag: (event: PointerEvent<HTMLButtonElement>) => void;
  };
  data: {
    collapsedGroups: Record<string, boolean>;
    config: AppConfig;
    pendingActionId: string | null;
    shortcutRegistration: ShortcutRegistrationStatus | null;
    sidebarGroupPointerDrag: SidebarGroupDragPreview | null;
    sidebarPointerDrag: SidebarDragPreview | null;
    visibleGroups: Array<{ name: string; buttons: LauncherButton[] }>;
  };
  timer?: ReactNode;
};

export function SidebarQuickLaunch({ actions, data, timer }: SidebarQuickLaunchProps) {
  probeRender("SidebarQuickLaunch");
  const {
    cancelSidebarGroupPointerDrag,
    cancelSidebarPointerDrag,
    finishSidebarGroupPointerDrag,
    finishSidebarPointerDrag,
    openContextMenu,
    openContextMenuFromKeyboard,
    openButtonBuilder,
    openDictionaryManually,
    renderSidebarButtonIcon,
    runActions,
    startSidebarGroupPointerDrag,
    startSidebarPointerDrag,
    toggleGroupCollapsed,
    updateSidebarGroupPointerDrag,
    updateSidebarPointerDrag,
  } = actions;
  const {
    collapsedGroups,
    config,
    pendingActionId,
    shortcutRegistration,
    sidebarGroupPointerDrag,
    sidebarPointerDrag,
    visibleGroups: visibleSidebarButtonGroups,
  } = data;
  useReorderMotion(
    "data-sidebar-button-id", sidebarPointerDrag?.id,
    sidebarPointerDrag?.targetButtonId, sidebarPointerDrag?.placement,
  );
  useReorderMotion(
    "data-sidebar-group-section", sidebarGroupPointerDrag?.group,
    sidebarGroupPointerDrag?.targetGroupName, sidebarGroupPointerDrag?.placement,
  );
  const allEmpty = visibleSidebarButtonGroups.length > 0 &&
    visibleSidebarButtonGroups.every((group) => group.buttons.length === 0);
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
    {visibleSidebarButtonGroups.map((group) => {
        const collapsed = collapsedGroups[group.name] ?? false;
        // P10-02: while a sidebar drag is in flight the open/close is instant (D33).
        const sidebarDragActive =
          sidebarPointerDrag !== null || sidebarGroupPointerDrag !== null;
        return (
          <section
            className={[
              "quickGroup",
              sidebarGroupPointerDrag?.group === group.name ? "quickGroup--dragging" : "",
              sidebarPointerDrag?.targetGroupName === group.name &&
              sidebarPointerDrag.group !== group.name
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
                {!allEmpty && <small>{group.buttons.length}</small>}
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
                  {!allEmpty && group.buttons.length === 0 && (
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
      })}
    {(allEmpty || visibleSidebarButtonGroups.length === 0) && (
      <div className="quickListHint">
        <EmptyHint
          icon="grid"
          heading="よく使うものをここに"
          detail="アプリやショートカット、URLをドラッグして追加できます。"
        />
      </div>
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
  {timer}
</aside>
  );
}
