import { useEffect, useRef, type MutableRefObject } from "react";
import type {
  ActiveTimer,
  MiniDoNowSnapshot,
  MiniTimerCommand,
  MiniTimerSnapshot,
} from "../app/dashboardTypes";
import type { LauncherProject } from "../types";
import type { SharedDeps } from "./sharedDeps";
import { emit, listen, type Event as TauriEvent } from "@tauri-apps/api/event";
import {
  MINI_DONOW_SNAPSHOT_EVENT,
  MINI_READY_EVENT,
  MINI_RETURN_EVENT,
  MINI_TIMER_COMMAND_EVENT,
  MINI_TIMER_SNAPSHOT_EVENT,
} from "../app/constants";

export interface MiniWindowSyncDeps
  extends Pick<SharedDeps, "activeTimer" | "config" | "returnToMain"> {
  finishActiveTimerRef: MutableRefObject<(timer: ActiveTimer) => void>;
  hideMiniWindow: () => Promise<void>;
  miniDoNowProjectRef: MutableRefObject<LauncherProject | null>;
  miniDoNowRef: MutableRefObject<MiniDoNowSnapshot>;
  miniSnapshot: MiniTimerSnapshot;
  miniSnapshotRef: MutableRefObject<MiniTimerSnapshot>;
  startDoNowProjectRef: MutableRefObject<
    (project: LauncherProject, timerKind: "short" | "normal" | "measure") => void
  >;
  togglePause: () => void;
}

export function useMiniWindowSync(deps: MiniWindowSyncDeps) {
  const {
    activeTimer,
    config,
    finishActiveTimerRef,
    hideMiniWindow,
    miniDoNowProjectRef,
    miniDoNowRef,
    miniSnapshot,
    miniSnapshotRef,
    returnToMain,
    startDoNowProjectRef,
    togglePause,
  } = deps;
  const lastMiniDoNowRef = useRef("");

  useEffect(() => {
    let disposed = false;
    // V165 PR 2.7: every listener is collected the moment it resolves, so a failure halfway
    // through the setup (or an early dispose) can never leave one registered behind.
    const cleanups: Array<() => void> = [];

    const register = async <T,>(event: string, onEvent: (event: TauriEvent<T>) => void) => {
      const unlisten = await listen<T>(event, onEvent);
      if (disposed) {
        unlisten();
        return;
      }
      cleanups.push(unlisten);
    };

    const setup = async () => {
      await register(MINI_READY_EVENT, () => {
        // The ref always holds the newest clock, including the ticks that no longer re-render App.
        void emit(MINI_TIMER_SNAPSHOT_EVENT, miniSnapshotRef.current).catch(() => undefined);
        void emit(MINI_DONOW_SNAPSHOT_EVENT, miniDoNowRef.current).catch(() => undefined);
      });
      await register<MiniTimerCommand>(MINI_TIMER_COMMAND_EVENT, (event) => {
        if (event.payload.action === "pause") {
          togglePause();
          return;
        }
        if (event.payload.action === "finish" && activeTimer) {
          finishActiveTimerRef.current(activeTimer);
          return;
        }
        // V165 PR 3.8: the idle mini's start button. Only for the Project the mini was showing,
        // only while no timer runs, and through the same start as the Do Now button.
        if (event.payload.action === "startDoNow" && !activeTimer) {
          const shown = miniDoNowRef.current;
          if (shown?.kind !== "ready" || shown.projectId !== event.payload.projectId) return;
          const project = miniDoNowProjectRef.current;
          if (project?.id === shown.projectId) startDoNowProjectRef.current(project, "short");
        }
      });
      await register(MINI_RETURN_EVENT, () => {
        void returnToMain().catch((error) =>
          console.error("[mini-mode] メイン復帰に失敗しました", error),
        );
      });
    };

    void setup().catch((error) => {
      console.error("[mini-mode] ミニ窓の同期を始められませんでした", error);
      // V165 PR 2.7: release whatever did register before the failure right away, not on unmount.
      cleanups.splice(0).forEach((dispose) => dispose());
    });

    return () => {
      disposed = true;
      cleanups.forEach((dispose) => dispose());
      cleanups.length = 0;
    };
  }, [
    activeTimer,
    finishActiveTimerRef,
    miniDoNowProjectRef,
    miniDoNowRef,
    miniSnapshotRef,
    returnToMain,
    startDoNowProjectRef,
    togglePause,
  ]);

  // V165 PR 3.8: the Do Now step is written during render; send it when it changed.
  useEffect(() => {
    const next = JSON.stringify(miniDoNowRef.current);
    if (next === lastMiniDoNowRef.current) return;
    lastMiniDoNowRef.current = next;
    void emit(MINI_DONOW_SNAPSHOT_EVENT, miniDoNowRef.current).catch(() => undefined);
  });

  useEffect(() => {
    void emit(MINI_TIMER_SNAPSHOT_EVENT, miniSnapshot).catch(() => undefined);
  }, [miniSnapshot]);

  useEffect(() => {
    if (config?.settings.miniMode !== false) return;
    void hideMiniWindow().catch(() => undefined);
  }, [hideMiniWindow, config?.settings.miniMode]);
}
