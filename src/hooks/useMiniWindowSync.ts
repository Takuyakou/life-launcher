/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect } from "react";
import type { MiniTimerCommand } from "../app/dashboardTypes";
import { emit, listen, type Event as TauriEvent } from "@tauri-apps/api/event";
import {
  MINI_READY_EVENT,
  MINI_RETURN_EVENT,
  MINI_TIMER_COMMAND_EVENT,
  MINI_TIMER_SNAPSHOT_EVENT,
} from "../app/constants";

type Deps = Record<string, any>;

export function useMiniWindowSync(deps: Deps) {
  const {
    activeTimer,
    config,
    finishActiveTimerRef,
    hideMiniWindow,
    miniSnapshot,
    miniSnapshotRef,
    returnToMain,
    togglePause,
  } = deps;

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
      });
      await register<MiniTimerCommand>(MINI_TIMER_COMMAND_EVENT, (event) => {
        if (event.payload.action === "pause") {
          togglePause();
          return;
        }
        if (event.payload.action === "finish" && activeTimer) {
          finishActiveTimerRef.current(activeTimer);
        }
      });
      await register(MINI_RETURN_EVENT, () => {
        void returnToMain().catch((error: any) =>
          console.error("[mini-mode] メイン復帰に失敗しました", error),
        );
      });
    };

    void setup().catch((error: any) => {
      console.error("[mini-mode] ミニ窓の同期を始められませんでした", error);
      // V165 PR 2.7: release whatever did register before the failure right away, not on unmount.
      cleanups.splice(0).forEach((dispose) => dispose());
    });

    return () => {
      disposed = true;
      cleanups.forEach((dispose) => dispose());
      cleanups.length = 0;
    };
  }, [activeTimer, finishActiveTimerRef, miniSnapshotRef, returnToMain, togglePause]);

  useEffect(() => {
    void emit(MINI_TIMER_SNAPSHOT_EVENT, miniSnapshot).catch(() => undefined);
  }, [miniSnapshot]);

  useEffect(() => {
    if (config?.settings.miniMode !== false) return;
    void hideMiniWindow().catch(() => undefined);
  }, [hideMiniWindow, config?.settings.miniMode]);
}
