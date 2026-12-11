import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  DICTIONARY_LAUNCH_REQUEST,
  INSTRUCTIONS_LAUNCH_REQUEST,
  LAUNCH_REQUEST_EVENT,
  MINI_TIMER_SNAPSHOT_EVENT,
  MINI_WINDOW_HEIGHT_PX,
  MINI_WINDOW_LABEL,
  MINI_WINDOW_WIDTH_PX,
} from "../app/constants";
import type { ActiveTimer, MiniTimerSnapshot, ToastTone } from "../app/dashboardTypes";
import {
  clearMiniPosition,
  createMiniReadyWaiter,
  isFiniteMiniPosition,
  readMiniPosition,
  resolveSafeMiniPosition,
  sameMiniPosition,
  waitForMiniWindowCreated,
  writeMiniPosition,
} from "../app/miniWindow";
import type { PersistResult } from "../app/saveQueue";
import type { ConfirmDialogRequest } from "../components/ConfirmDialog";
import { openDictionaryWindow, toggleDictionaryWindow } from "../dictionaryWindow";
import {
  openInstructionWindow,
  readLastInstructionPath,
  toggleInstructionWindow,
} from "../instructionWindow";
import { focusDashboardWindow, takeLaunchRequest, type TestProfileInfo } from "../tauri";
import type { AppConfig, MiniWindowPosition } from "../types";

// V170 A8: the other windows, moved out of App as they were (same functions, same dependencies,
// same order): the mini timer window (open, hide, back to main, the position reset), opening the
// instruction and dictionary windows, and the global shortcut / launch request events that drive
// them. App calls this where the code used to be, so the effects run in the same place.
export type AppWindowsDeps = {
  activeTimerRef: MutableRefObject<ActiveTimer | null>;
  buildMiniSnapshot: (timer: ActiveTimer | null, nowValue: number) => MiniTimerSnapshot;
  config: AppConfig | null;
  /** v1.8.0 E3 (H-17): the config as it is now, for writes made after waiting on something. */
  configRef: MutableRefObject<AppConfig | null>;
  expandedTimerOpen: boolean;
  persistConfig: (nextConfig: AppConfig) => Promise<PersistResult>;
  requestConfirmation: (request: ConfirmDialogRequest) => void;
  showToast: (tone: ToastTone, message: string) => void;
  testProfile: TestProfileInfo | null;
};

export function useAppWindows({
  activeTimerRef,
  buildMiniSnapshot,
  config,
  configRef,
  expandedTimerOpen,
  persistConfig,
  requestConfirmation,
  showToast,
  testProfile,
}: AppWindowsDeps) {
  const [miniTransitioning, setMiniTransitioning] = useState(false);
  const miniWindowRef = useRef<WebviewWindow | null>(null);
  const miniModeOpenRef = useRef(false);
  const miniTransitioningRef = useRef(false);

  const configuredMiniPosition = useCallback((): MiniWindowPosition | null => {
    return config?.settings.miniWindowPosition ?? readMiniPosition();
  }, [config?.settings.miniWindowPosition]);

  const placeMiniWindowSafely = useCallback(
    async (miniWindow: WebviewWindow, preferredPosition: MiniWindowPosition | null) => {
      const safePosition = await resolveSafeMiniPosition(preferredPosition);
      await miniWindow.setPosition(new PhysicalPosition(safePosition.x, safePosition.y));
      writeMiniPosition(safePosition.x, safePosition.y);
      return safePosition;
    },
    [],
  );

  const ensureMiniWindow = useCallback(
    async (shouldShow = true) => {
      const existing = await WebviewWindow.getByLabel(MINI_WINDOW_LABEL);
      const preferredPosition = configuredMiniPosition();

      if (existing) {
        miniWindowRef.current = existing;
        const currentPosition = await existing.outerPosition().catch(() => null);
        const safePosition = await resolveSafeMiniPosition(
          isFiniteMiniPosition(currentPosition) ? currentPosition : preferredPosition,
        );
        if (!sameMiniPosition(currentPosition, safePosition)) {
          await existing.setPosition(new PhysicalPosition(safePosition.x, safePosition.y));
        }
        writeMiniPosition(safePosition.x, safePosition.y);
        if (shouldShow) {
          await existing.show().catch(() => undefined);
        }
        return existing;
      }

      const safePosition = await resolveSafeMiniPosition(preferredPosition);
      const readyWaiter = await createMiniReadyWaiter();
      const miniWindow = new WebviewWindow(MINI_WINDOW_LABEL, {
        url: "/?view=mini",
        title: "Life Launcher Timer",
        x: safePosition.x,
        y: safePosition.y,
        width: MINI_WINDOW_WIDTH_PX,
        height: MINI_WINDOW_HEIGHT_PX,
        minWidth: MINI_WINDOW_WIDTH_PX,
        minHeight: MINI_WINDOW_HEIGHT_PX,
        resizable: false,
        decorations: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        focus: false,
        focusable: false,
        visible: false,
        // テスト用の起動では、WebView2 のデータもテスト用のフォルダに置く。
        ...(testProfile?.webviewDataDir ? { dataDirectory: testProfile.webviewDataDir } : {}),
      });
      try {
        await Promise.all([waitForMiniWindowCreated(miniWindow), readyWaiter.promise]);
      } catch (error) {
        miniWindowRef.current = null;
        await miniWindow.close().catch(() => undefined);
        throw error;
      } finally {
        readyWaiter.dispose();
      }
      miniWindowRef.current = miniWindow;
      writeMiniPosition(safePosition.x, safePosition.y);
      if (shouldShow) {
        await miniWindow.show();
      }
      return miniWindow;
    },
    [configuredMiniPosition, testProfile?.webviewDataDir],
  );

  // v1.8.0 F1 (利用者 2026-12-10): the main window comes back from the mini timer with the
  // dictionary's motion instead of at once. "resting" = faded while hidden behind the mini timer
  // (set only there, so a normal launch or the tray is unchanged); the show turns it "entering".
  const [mainPresence, setMainPresence] = useState<"shown" | "resting" | "entering">("shown");
  const enterMainFromRest = useCallback(() => {
    setMainPresence((current) => (current === "resting" ? "entering" : current));
  }, []);
  const finishMainEnter = useCallback(() => setMainPresence("shown"), []);
  // Safety net: however the main window is shown again (the tray, a second launch, the dictionary's
  // taskbar button), a faded page comes back in and can never stay blank.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") enterMainFromRest();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", enterMainFromRest);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", enterMainFromRest);
    };
  }, [enterMainFromRest]);

  const openMiniMode = useCallback(async () => {
    if (expandedTimerOpen) return;
    if (!config?.settings.miniMode) {
      showToast("warn", "設定で「ミニタイマーを使う」をオンにしてください");
      return;
    }
    let stage = "メイン画面の取得";
    let miniWindow: WebviewWindow | null = null;
    try {
      const mainWindow = await WebviewWindow.getByLabel("main");
      if (!mainWindow) {
        throw new Error("メインウィンドウが見つかりません");
      }
      stage = "ミニ画面の準備";
      miniWindow = await ensureMiniWindow(false);
      stage = "ミニ画面の表示";
      await miniWindow.show();
      stage = "タイマー状態の同期";
      await emit(
        MINI_TIMER_SNAPSHOT_EVENT,
        buildMiniSnapshot(activeTimerRef.current, Date.now()),
      );
      stage = "メイン画面の非表示";
      await mainWindow.hide();
      setMainPresence("resting");
      miniModeOpenRef.current = true;
    } catch (error) {
      miniModeOpenRef.current = false;
      setMainPresence("shown");
      await miniWindow?.hide().catch(() => undefined);
      await focusDashboardWindow().catch(() => undefined);
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[mini-mode] ${stage}で失敗しました`, error);
      showToast("warn", `ミニタイマーを開けません (${stage}): ${message}`);
    }
  }, [
    activeTimerRef,
    buildMiniSnapshot,
    config?.settings.miniMode,
    ensureMiniWindow,
    expandedTimerOpen,
    showToast,
  ]);

  const hideMiniWindow = useCallback(async () => {
    const existing = miniWindowRef.current ?? (await WebviewWindow.getByLabel(MINI_WINDOW_LABEL));
    miniModeOpenRef.current = false;
    if (!existing) return;
    miniWindowRef.current = existing;

    const currentPosition = await existing.outerPosition().catch(() => null);
    // v1.8.0 E3 (敵対的レビュー H-17): the config as it is after the wait, not as it was when this
    // function was made (a save in between would be undone).
    const latest = configRef.current;
    if (latest && isFiniteMiniPosition(currentPosition)) {
      const nextPosition = {
        x: Math.round(currentPosition.x),
        y: Math.round(currentPosition.y),
      };
      writeMiniPosition(nextPosition.x, nextPosition.y);
      if (!sameMiniPosition(latest.settings.miniWindowPosition, nextPosition)) {
        await persistConfig({
          ...latest,
          settings: {
            ...latest.settings,
            miniWindowPosition: nextPosition,
          },
        });
      }
    }

    await existing.hide();
  }, [configRef, persistConfig]);

  const returnToMain = useCallback(async () => {
    await focusDashboardWindow();
    enterMainFromRest();
    await hideMiniWindow();
  }, [enterMainFromRest, hideMiniWindow]);

  const toggleMainFromShortcut = useCallback(async () => {
    const mainWindow = getCurrentWindow();
    const [visible, minimized, focused] = await Promise.all([
      mainWindow.isVisible(),
      mainWindow.isMinimized(),
      mainWindow.isFocused(),
    ]);
    if (visible && !minimized && focused) {
      await mainWindow.close();
      return;
    }
    await returnToMain();
  }, [returnToMain]);

  const toggleMiniMode = useCallback(async () => {
    if (miniTransitioningRef.current) return;
    miniTransitioningRef.current = true;
    setMiniTransitioning(true);
    try {
      if (miniModeOpenRef.current) {
        await returnToMain();
      } else {
        await openMiniMode();
      }
    } finally {
      miniTransitioningRef.current = false;
      setMiniTransitioning(false);
    }
  }, [openMiniMode, returnToMain]);

  const resetMiniWindowPosition = useCallback(async () => {
    if (!config) return false;
    const saved = await persistConfig({
      ...config,
      settings: {
        ...config.settings,
        miniWindowPosition: null,
      },
    });
    if (saved !== "ok") {
      return false;
    }
    clearMiniPosition();

    const existing = miniWindowRef.current ?? (await WebviewWindow.getByLabel(MINI_WINDOW_LABEL));
    if (existing) {
      miniWindowRef.current = existing;
      await placeMiniWindowSafely(existing, null);
    }
    showToast("ok", "ミニウィンドウ位置をリセットしました");
    return true;
  }, [config, persistConfig, placeMiniWindowSafely, showToast]);

  const requestMiniWindowPositionReset = useCallback(() => {
    requestConfirmation({
      title: "ミニウィンドウ位置をリセットしますか？",
      message: "次に開くとき、安全な初期位置へ戻します。",
      confirmLabel: "リセットする",
      processingLabel: "リセットしています…",
      tone: "warning",
      onConfirm: resetMiniWindowPosition,
    });
  }, [requestConfirmation, resetMiniWindowPosition]);

  const openInstructionsManually = useCallback(async () => {
    try {
      await openInstructionWindow({
        path: readLastInstructionPath() ?? undefined,
        focus: true,
      });
    } catch (error) {
      showToast(
        "error",
        `手順書を開けません: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }, [showToast]);

  // v1.8.0 F5: the instruction shortcut key toggles the viewer, like the dictionary's.
  const toggleInstructionsFromShortcut = useCallback(async () => {
    try {
      await toggleInstructionWindow();
    } catch (error) {
      showToast(
        "error",
        `手順書を開けません: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }, [showToast]);

  const openDictionaryManually = useCallback(async () => {
    try {
      await openDictionaryWindow();
    } catch (error) {
      showToast(
        "error",
        `辞書ウィンドウを開けません: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }, [showToast]);
  const toggleDictionaryFromShortcut = useCallback(async () => {
    try {
      await toggleDictionaryWindow();
    } catch (error) {
      showToast(
        "error",
        "辞書ウィンドウを切り替えられません: " +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }, [showToast]);

  useEffect(() => {
    let mounted = true;
    let cleanup: Array<() => void> = [];

    const setup = async () => {
      const unlistenMain = await listen("main-shortcut-toggle", () => {
        void toggleMainFromShortcut().catch((error) =>
          console.error("[main-shortcut] メイン表示の切り替えに失敗しました", error),
        );
      });
      const unlistenLauncher = await listen("launcher-shortcut-toggle", () => {
        if (mounted) void toggleDictionaryFromShortcut();
      });
      const unlistenMini = await listen("mini-shortcut-toggle", () => {
        void toggleMiniMode();
      });
      const unlistenInstruction = await listen("instruction-shortcut-toggle", () => {
        if (mounted) void toggleInstructionsFromShortcut();
      });

      if (mounted) {
        cleanup = [unlistenMain, unlistenLauncher, unlistenMini, unlistenInstruction];
      } else {
        unlistenMain();
        unlistenLauncher();
        unlistenMini();
        unlistenInstruction();
      }
    };

    void setup();
    return () => {
      mounted = false;
      cleanup.forEach((dispose) => dispose());
    };
  }, [
    toggleDictionaryFromShortcut,
    toggleInstructionsFromShortcut,
    toggleMainFromShortcut,
    toggleMiniMode,
  ]);

  // V165 PR 3.11: started from the dictionary's own taskbar button. A cold start keeps the main
  // window hidden (Rust) and leaves the request here; a running app gets it as an event.
  // v1.8.0 E2 (敵対的レビュー M-3): Rust keeps every request until it is taken, and the event only
  // says that one is waiting, so a request made while this page was still starting is not lost
  // and is not handled twice.
  useEffect(() => {
    let disposed = false;
    const handle = (request: unknown) => {
      if (disposed) return;
      if (request === DICTIONARY_LAUNCH_REQUEST) void openDictionaryManually();
      // v1.8.0 G1: from the instruction viewer's own button: the viewer, at the front.
      else if (request === INSTRUCTIONS_LAUNCH_REQUEST) void openInstructionsManually();
    };
    const take = () => void takeLaunchRequest().then(handle);
    const unlisten = listen<string>(LAUNCH_REQUEST_EVENT, take);
    take();
    return () => {
      disposed = true;
      void unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, [openDictionaryManually, openInstructionsManually]);

  return {
    finishMainEnter,
    hideMiniWindow,
    mainPresence,
    miniTransitioning,
    openDictionaryManually,
    openInstructionsManually,
    requestMiniWindowPositionReset,
    returnToMain,
    toggleDictionaryFromShortcut,
    toggleMiniMode,
  };
}
