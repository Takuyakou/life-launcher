import { invoke } from "@tauri-apps/api/core";
import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  availableMonitors,
  currentMonitor,
  monitorFromPoint,
  primaryMonitor,
  type Monitor,
} from "@tauri-apps/api/window";
import { testProfileWebviewDataDir } from "./tauri";
import { readDictionaryFocusLock } from "./components/dictionary/dictionaryWindowShared";

export const DICTIONARY_WINDOW_LABEL = "dictionary";
export const DICTIONARY_READY_EVENT = "dictionary-ready";
export const DICTIONARY_SHOWN_EVENT = "dictionary-shown";
/** V165 PR 3.8: sent after the window is hidden, so the page can wait faded for the next show. */
export const DICTIONARY_HIDDEN_EVENT = "dictionary-hidden";
/** v1.8.0 D4: sent just before a shortcut-key show; the page comes out at once (no fade-in). */
export const DICTIONARY_INSTANT_SHOW_EVENT = "dictionary-instant-show";
export const DICTIONARY_VISIBILITY_EVENT = "dictionary-visibility-changed";
export const DICTIONARY_LOCK_EVENT = "dictionary-lock-changed";

const INITIAL_WIDTH = 760;
const INITIAL_HEIGHT = 520;
const MIN_WIDTH = 420;
const MIN_HEIGHT = 300;
const SAFE_MARGIN = 16;
const WINDOW_STATE_POSITION_AND_SIZE = 3;
const TOGGLE_EVENT_DEDUPLICATION_MS = 250;

let openInFlight: Promise<WebviewWindow> | null = null;
let toggleInFlight: Promise<void> | null = null;
let lastToggleRequestAt = 0;

function dictionaryUrl(): string {
  return "/?view=dictionary";
}

function monitorBounds(monitor: Pick<Monitor, "workArea">) {
  return {
    left: monitor.workArea.position.x,
    top: monitor.workArea.position.y,
    right: monitor.workArea.position.x + monitor.workArea.size.width,
    bottom: monitor.workArea.position.y + monitor.workArea.size.height,
  };
}

type WindowGeometry = {
  position: { x: number; y: number };
  size: { width: number; height: number };
};

/** Centre of the window in physical pixels. Both shortcuts sample the cursor on every opening. */
export type DictionaryAnchor = { x: number; y: number };

/** V165 PR 4a.9: the position that puts the dictionary's centre on the anchor. The result still
    goes through resolveDictionaryWindowGeometry, which keeps it inside the monitor. */
export function anchoredDictionaryPosition(
  anchor: DictionaryAnchor,
  size: WindowGeometry["size"],
): WindowGeometry["position"] {
  return {
    x: Math.round(anchor.x - size.width / 2),
    y: Math.round(anchor.y - size.height / 2),
  };
}

export async function shortcutCursorPosition(): Promise<DictionaryAnchor | null> {
  return invoke<DictionaryAnchor | null>("dictionary_shortcut_anchor").catch(() => null);
}

export function resolveDictionaryWindowGeometry(
  position: WindowGeometry["position"],
  size: WindowGeometry["size"],
  monitor: Pick<Monitor, "workArea">,
): WindowGeometry {
  const bounds = monitorBounds(monitor);
  const availableWidth = Math.max(1, bounds.right - bounds.left - SAFE_MARGIN * 2);
  const availableHeight = Math.max(1, bounds.bottom - bounds.top - SAFE_MARGIN * 2);
  const width = Math.min(size.width, availableWidth);
  const height = Math.min(size.height, availableHeight);
  const minX = bounds.left + SAFE_MARGIN;
  const minY = bounds.top + SAFE_MARGIN;
  const maxX = Math.max(minX, bounds.right - width - SAFE_MARGIN);
  const maxY = Math.max(minY, bounds.bottom - height - SAFE_MARGIN);
  const centerX = position.x + size.width / 2;
  const centerY = position.y + size.height / 2;
  const isCenteredOnTarget =
    centerX >= bounds.left &&
    centerX < bounds.right &&
    centerY >= bounds.top &&
    centerY < bounds.bottom;

  return {
    position: {
      x: isCenteredOnTarget
        ? Math.min(Math.max(position.x, minX), maxX)
        : Math.round(minX + (maxX - minX) / 2),
      y: isCenteredOnTarget
        ? Math.min(Math.max(position.y, minY), maxY)
        : Math.round(minY + (maxY - minY) / 2),
    },
    size: { width, height },
  };
}

async function placeDictionaryWindowSafely(
  dictionaryWindow: WebviewWindow,
  anchor: DictionaryAnchor | null = null,
) {
  const [monitors, ownerMonitor, fallbackMonitor, anchorMonitor] = await Promise.all([
    availableMonitors(),
    currentMonitor().catch(() => null),
    primaryMonitor().catch(() => null),
    anchor ? monitorFromPoint(anchor.x, anchor.y).catch(() => null) : Promise.resolve(null),
  ]);
  const targetMonitor = anchorMonitor ?? ownerMonitor ?? fallbackMonitor ?? monitors[0];
  if (!targetMonitor) return;

  const [position, size] = await Promise.all([
    dictionaryWindow.outerPosition().catch(() => null),
    dictionaryWindow.outerSize().catch(() => null),
  ]);
  if (!position || !size) return;

  const wanted = anchor && anchorMonitor ? anchoredDictionaryPosition(anchor, size) : position;
  const geometry = resolveDictionaryWindowGeometry(wanted, size, targetMonitor);

  if (geometry.size.width !== size.width || geometry.size.height !== size.height) {
    await dictionaryWindow.setSize(new PhysicalSize(geometry.size.width, geometry.size.height));
  }

  if (geometry.position.x !== position.x || geometry.position.y !== position.y) {
    await dictionaryWindow.setPosition(
      new PhysicalPosition(geometry.position.x, geometry.position.y),
    );
  }
}

async function restoreDictionaryWindowBounds() {
  await invoke("plugin:window-state|restore_state", {
    label: DICTIONARY_WINDOW_LABEL,
    flags: WINDOW_STATE_POSITION_AND_SIZE,
  });
}

async function saveDictionaryWindowBounds() {
  await invoke("plugin:window-state|save_window_state", {
    flags: WINDOW_STATE_POSITION_AND_SIZE,
  });
}

/** V165 PR 4a.7: just before a hidden dictionary is shown, give it its own taskbar button (it
    stays the main window's child). Hiding takes the button away. A failure only leaves it
    without one. */
async function prepareDictionaryTaskbarButton() {
  await invoke("prepare_dictionary_taskbar_button").catch(() => undefined);
}

/** V165 PR 4a.8: after the dictionary is shown (and unminimized), put its button on the taskbar.
    Showing rewrites the window's extended style, so this cannot be done before. */
async function showDictionaryTaskbarButton() {
  await invoke("show_dictionary_taskbar_button").catch(() => undefined);
}

async function clearDictionaryTaskbarButton() {
  await invoke("clear_dictionary_taskbar_button").catch(() => undefined);
}

/** v1.8.0 D4: the shortcut key shows and hides the dictionary at once — Windows' own fade of the
    window is turned off for it (and on again for every other way in or out). A failure only
    leaves the fade. */
async function setDictionaryWindowMotion(instant: boolean) {
  await invoke("set_dictionary_window_motion", { instant }).catch(() => undefined);
}

type DictionaryShowOptions = {
  /** Skip the fade for the shortcut key, Escape and successful item launches. */
  instant?: boolean;
};

async function showAndFocusDictionaryWindow(
  dictionaryWindow: WebviewWindow,
  anchor: DictionaryAnchor | null = null,
  options: DictionaryShowOptions & { initial?: boolean } = {},
) {
  const comingOut = !(await dictionaryWindow.isVisible().catch(() => true));
  // V165 PR 4a.9: only a dictionary coming out goes to the anchor; one already shown stays put.
  if (comingOut) {
    await placeDictionaryWindowSafely(dictionaryWindow, anchor);
    const instant = options.instant === true;
    await setDictionaryWindowMotion(instant);
    if (instant) {
      await emitTo(DICTIONARY_WINDOW_LABEL, DICTIONARY_INSTANT_SHOW_EVENT).catch(() => undefined);
    }
    await prepareDictionaryTaskbarButton();
  }
  await dictionaryWindow.show();
  await dictionaryWindow.unminimize();
  if (comingOut) await showDictionaryTaskbarButton();
  await dictionaryWindow.setFocus();
  await emitTo(DICTIONARY_WINDOW_LABEL, DICTIONARY_SHOWN_EVENT, { initial: options.initial === true });
  await setDictionaryMainDimmed(true);
}

function waitForWindowCreated(dictionaryWindow: WebviewWindow): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      callback();
    };

    void dictionaryWindow
      .once("tauri://created", () => finish(resolve))
      .catch((error) => {
        finish(() => reject(error));
      });
    void dictionaryWindow
      .once<unknown>("tauri://error", (event) => {
        finish(() =>
          reject(new Error(String(event.payload ?? "Failed to create Dictionary window."))),
        );
      })
      .catch((error) => finish(() => reject(error)));
  });
}

async function createDictionaryReadyWaiter(timeoutMs = 10_000): Promise<{
  promise: Promise<void>;
  dispose: () => void;
}> {
  let settled = false;
  let resolveReady: () => void = () => undefined;
  let rejectReady: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const timeoutId = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    rejectReady(new Error("Timed out while preparing Dictionary window."));
  }, timeoutMs);
  const unlisten = await listen(DICTIONARY_READY_EVENT, () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(timeoutId);
    resolveReady();
  });

  return {
    promise,
    dispose: () => {
      window.clearTimeout(timeoutId);
      unlisten();
    },
  };
}

async function openDictionaryWindowInternal(
  anchor: DictionaryAnchor | null,
  options: DictionaryShowOptions,
): Promise<WebviewWindow> {
  const existing = await WebviewWindow.getByLabel(DICTIONARY_WINDOW_LABEL);
  if (existing) {
    await showAndFocusDictionaryWindow(existing, anchor, options);
    return existing;
  }

  const readyWaiter = await createDictionaryReadyWaiter();
  // テスト用の起動では、WebView2 のデータもテスト用のフォルダに置く。
  const testProfileDataDir = await testProfileWebviewDataDir();
  const dictionaryWindow = new WebviewWindow(DICTIONARY_WINDOW_LABEL, {
    url: dictionaryUrl(),
    title: "Life Launcher - Dictionary",
    width: INITIAL_WIDTH,
    height: INITIAL_HEIGHT,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    resizable: true,
    decorations: false,
    skipTaskbar: true,
    parent: "main",
    alwaysOnTop: readDictionaryFocusLock(),
    focus: false,
    visible: false,
    ...(testProfileDataDir ? { dataDirectory: testProfileDataDir } : {}),
  });

  try {
    await Promise.all([waitForWindowCreated(dictionaryWindow), readyWaiter.promise]);
    await restoreDictionaryWindowBounds();
    await showAndFocusDictionaryWindow(dictionaryWindow, anchor, { ...options, initial: true });
    return dictionaryWindow;
  } catch (error) {
    await dictionaryWindow.close().catch(() => undefined);
    throw error;
  } finally {
    readyWaiter.dispose();
  }
}

export function openDictionaryWindow(
  anchor: DictionaryAnchor | null = null,
  options: DictionaryShowOptions = {},
): Promise<WebviewWindow> {
  if (openInFlight) return openInFlight;
  openInFlight = openDictionaryWindowInternal(anchor, options).finally(() => {
    openInFlight = null;
  });
  return openInFlight;
}

export async function hideDictionaryWindow(options: DictionaryShowOptions = {}): Promise<void> {
  const dictionaryWindow = await WebviewWindow.getByLabel(DICTIONARY_WINDOW_LABEL);
  if (!dictionaryWindow) return;
  // A failed position save should not prevent the user from closing the window.
  await saveDictionaryWindowBounds().catch((error) => {
    console.warn("Could not save dictionary window bounds", error);
  });
  await setDictionaryWindowMotion(options.instant === true);
  await dictionaryWindow.hide();
  await clearDictionaryTaskbarButton();
  await setDictionaryMainDimmed(false);
  // V165 PR 3.8: after the hide (Windows' own close motion has the last frame), the page goes to
  // its faded state so the next show can fade in instead of popping in.
  await emitTo(DICTIONARY_WINDOW_LABEL, DICTIONARY_HIDDEN_EVENT).catch(() => undefined);
}

export function setDictionaryMainDimmed(dimmed: boolean): Promise<void> {
  return emitTo("main", DICTIONARY_VISIBILITY_EVENT, dimmed);
}

/** V163-C4: tell the main window whether the dictionary keeps the main screen locked. */
export function setDictionaryMainLocked(locked: boolean): Promise<void> {
  return emitTo("main", DICTIONARY_LOCK_EVENT, locked);
}

/** V163-C4: bring the visible dictionary forward again (the locked scrim uses this).
    Returns false when there is no dictionary window, so the main window can drop the lock. */
export async function focusDictionaryWindowIfVisible(): Promise<boolean> {
  const dictionaryWindow = await WebviewWindow.getByLabel(DICTIONARY_WINDOW_LABEL);
  if (!dictionaryWindow) return false;
  if (!(await dictionaryWindow.isVisible())) return false;
  await showAndFocusDictionaryWindow(dictionaryWindow);
  return true;
}

/** Only the shortcut key toggles. A hidden dictionary goes to the cursor, a visible one stays put. */
async function toggleDictionaryWindowInternal(): Promise<void> {
  const dictionaryWindow = await WebviewWindow.getByLabel(DICTIONARY_WINDOW_LABEL);
  // A manual open can already have created the hidden window while its first load is pending.
  if (openInFlight) {
    await openInFlight;
    return;
  }
  if (!dictionaryWindow) {
    await openDictionaryWindow(await shortcutCursorPosition(), { instant: true });
    return;
  }

  const [visible, focused] = await Promise.all([
    dictionaryWindow.isVisible(),
    dictionaryWindow.isFocused(),
  ]);
  if (visible && focused) {
    await hideDictionaryWindow({ instant: true });
    return;
  }

  await showAndFocusDictionaryWindow(
    dictionaryWindow,
    visible ? null : await shortcutCursorPosition(),
    { instant: true },
  );
}

export function toggleDictionaryWindow(): Promise<void> {
  if (toggleInFlight) return toggleInFlight;

  const requestedAt = Date.now();
  if (requestedAt - lastToggleRequestAt < TOGGLE_EVENT_DEDUPLICATION_MS) {
    return Promise.resolve();
  }
  lastToggleRequestAt = requestedAt;

  toggleInFlight = toggleDictionaryWindowInternal().finally(() => {
    toggleInFlight = null;
  });
  return toggleInFlight;
}

export async function announceDictionaryReady(): Promise<void> {
  await emit(DICTIONARY_READY_EVENT);
}

export function listenForDictionaryShown(onShown: (initial: boolean) => void): Promise<() => void> {
  return listen<{ initial: boolean } | null>(DICTIONARY_SHOWN_EVENT, ({ payload }) =>
    onShown(payload?.initial === true),
  );
}

export function listenForDictionaryHidden(onHidden: () => void): Promise<() => void> {
  return listen(DICTIONARY_HIDDEN_EVENT, onHidden);
}

export function listenForDictionaryInstantShow(onInstantShow: () => void): Promise<() => void> {
  return listen(DICTIONARY_INSTANT_SHOW_EVENT, onInstantShow);
}
