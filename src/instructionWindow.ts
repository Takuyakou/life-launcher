import { PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  availableMonitors,
  monitorFromPoint,
  primaryMonitor,
  type Monitor,
} from "@tauri-apps/api/window";
import {
  anchoredDictionaryPosition,
  resolveDictionaryWindowGeometry,
  shortcutCursorPosition,
  type DictionaryAnchor,
} from "./dictionaryWindow";
import { testProfileWebviewDataDir } from "./tauri";

export const INSTRUCTION_WINDOW_LABEL = "life-launcher-instruction";
export const INSTRUCTION_OPEN_EVENT = "instruction-open-requested";
export const INSTRUCTION_READY_EVENT = "instruction-ready";
export const INSTRUCTION_INITIALIZING_EVENT = "instruction-initializing";
const FIRST_CONTENT_WAIT_MS = 400;
export const INSTRUCTION_WINDOW_SHOW_EVENT = "instruction-window-show";
/** v1.8.0 F5: sent to the viewer after a hidden viewer is shown, so its page fades in. */
export const INSTRUCTION_SHOWN_EVENT = "instruction-shown";
export const INSTRUCTION_RELOAD_TREE_EVENT = "instruction-reload-tree";
/** V160-B4: sent between windows after a book remembers a new page. */
export const INSTRUCTION_BOOK_STATE_CHANGED_EVENT = "instruction-book-state-changed";
export const INSTRUCTION_LAST_OPENED_PATH_KEY = "life-launcher-instruction-last-opened-path";
export const INSTRUCTION_SIDEBAR_COLLAPSED_KEY = "life-launcher-instruction-sidebar-collapsed";
export const INSTRUCTION_SIDEBAR_WIDTH_KEY = "life-launcher-instruction-sidebar-width";
/** The lock controls both staying on top and keeping the viewer open on blur. */
export const INSTRUCTION_FOCUS_LOCK_KEY = "life-launcher-instruction-focus-lock";

const INITIAL_WIDTH = 960;
const INITIAL_HEIGHT = 680;
const MIN_WIDTH = 720;
const MIN_HEIGHT = 480;
const SAFE_MARGIN = 16;
const WINDOW_STATE_POSITION_AND_SIZE = 3;
const TOGGLE_EVENT_DEDUPLICATION_MS = 250;

let toggleInFlight: Promise<void> | null = null;
let lastToggleRequestAt = 0;

export type InstructionWindowSizePreset = "compact" | "standard" | "large" | "extraLarge";

export const INSTRUCTION_WINDOW_SIZE_PRESETS: Record<
  InstructionWindowSizePreset,
  { width: number; height: number }
> = {
  compact: { width: 760, height: 540 },
  standard: { width: 960, height: 680 },
  large: { width: 1280, height: 840 },
  extraLarge: { width: 1920, height: 1080 },
};

export type InstructionOpenRequest = {
  path?: string;
};

export type InstructionWindowOpenOptions = InstructionOpenRequest & {
  focus: boolean;
  /** v1.8.0 F5: where a hidden viewer comes out when the shortcut key shows it (its centre goes
      here, as with the dictionary). A viewer already shown is not moved. */
  anchor?: DictionaryAnchor | null;
};

/** v1.8.0 D1: unlocked unless it was turned on, like the dictionary (F5 had it locked). The
    choice is kept once made. */
export function readInstructionFocusLock(): boolean {
  try {
    return window.localStorage.getItem(INSTRUCTION_FOCUS_LOCK_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeInstructionFocusLock(locked: boolean) {
  try {
    window.localStorage.setItem(INSTRUCTION_FOCUS_LOCK_KEY, String(locked));
  } catch {
    // The open viewer still keeps the state when storage is unavailable.
  }
}

export function readLastInstructionPath(): string | null {
  const path = window.localStorage.getItem(INSTRUCTION_LAST_OPENED_PATH_KEY)?.trim();
  return path && /^[A-Za-z]:[\\/]/.test(path) ? path : null;
}

export function writeLastInstructionPath(path: string) {
  window.localStorage.setItem(INSTRUCTION_LAST_OPENED_PATH_KEY, path);
}

export function readInstructionSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(INSTRUCTION_SIDEBAR_COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeInstructionSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(INSTRUCTION_SIDEBAR_COLLAPSED_KEY, String(collapsed));
  } catch {
    // Ignore storage quota or private mode restrictions.
  }
}

export function readInstructionSidebarWidth(fallback: number): number {
  try {
    const raw = window.localStorage.getItem(INSTRUCTION_SIDEBAR_WIDTH_KEY);
    if (!raw) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function writeInstructionSidebarWidth(width: number) {
  try {
    window.localStorage.setItem(INSTRUCTION_SIDEBAR_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // Ignore storage quota or private mode restrictions.
  }
}

function monitorBounds(monitor: Monitor) {
  return {
    left: monitor.workArea.position.x,
    top: monitor.workArea.position.y,
    right: monitor.workArea.position.x + monitor.workArea.size.width,
    bottom: monitor.workArea.position.y + monitor.workArea.size.height,
  };
}

export function nextInstructionWindowSizePreset(
  width: number,
  height: number,
  maxWidth = Number.POSITIVE_INFINITY,
  maxHeight = Number.POSITIVE_INFINITY,
): InstructionWindowSizePreset {
  const presets = (
    Object.entries(INSTRUCTION_WINDOW_SIZE_PRESETS) as Array<
      [InstructionWindowSizePreset, { width: number; height: number }]
    >
  ).map(([preset, size]) => [
    preset,
    { width: Math.min(size.width, maxWidth), height: Math.min(size.height, maxHeight) },
  ] as const);
  const tolerance = 24;
  const currentIndex = presets.findIndex(
    ([, size]) =>
      Math.abs(size.width - width) <= tolerance && Math.abs(size.height - height) <= tolerance,
  );
  if (currentIndex >= 0) {
    const following = presets[(currentIndex + 1) % presets.length];
    if (following) return following[0];
  }
  return presets.find(([, size]) => size.width > width || size.height > height)?.[0] ?? "compact";
}

export function fitInstructionWindowBounds(
  current: { x: number; y: number; width: number; height: number },
  workArea: { x: number; y: number; width: number; height: number },
  desired: { width: number; height: number },
) {
  const availableWidth = Math.max(1, workArea.width - SAFE_MARGIN * 2);
  const availableHeight = Math.max(1, workArea.height - SAFE_MARGIN * 2);
  const width = Math.min(desired.width, availableWidth);
  const height = Math.min(desired.height, availableHeight);
  const centerX = current.x + current.width / 2;
  const centerY = current.y + current.height / 2;
  const minX = workArea.x + SAFE_MARGIN;
  const minY = workArea.y + SAFE_MARGIN;
  const maxX = Math.max(minX, workArea.x + workArea.width - width - SAFE_MARGIN);
  const maxY = Math.max(minY, workArea.y + workArea.height - height - SAFE_MARGIN);
  return {
    x: Math.round(Math.min(Math.max(centerX - width / 2, minX), maxX)),
    y: Math.round(Math.min(Math.max(centerY - height / 2, minY), maxY)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export async function cycleInstructionWindowSize(
  instructionWindow = WebviewWindow.getCurrent(),
): Promise<InstructionWindowSizePreset> {
  const monitors = await availableMonitors();
  const fallbackMonitor = (await primaryMonitor()) ?? monitors[0];
  if (!fallbackMonitor) throw new Error("表示先のモニターを取得できません");

  const [position, size] = await Promise.all([
    instructionWindow.outerPosition(),
    instructionWindow.outerSize(),
  ]);
  const centerX = position.x + size.width / 2;
  const centerY = position.y + size.height / 2;
  const monitor =
    monitors.find((candidate) => {
      const bounds = monitorBounds(candidate);
      return centerX >= bounds.left && centerX < bounds.right && centerY >= bounds.top && centerY < bounds.bottom;
    }) ?? fallbackMonitor;
  const scaleFactor = monitor.scaleFactor || 1;
  const logicalWidth = size.width / scaleFactor;
  const logicalHeight = size.height / scaleFactor;
  const availableLogicalWidth = Math.max(
    1,
    (monitor.workArea.size.width - SAFE_MARGIN * 2) / scaleFactor,
  );
  const availableLogicalHeight = Math.max(
    1,
    (monitor.workArea.size.height - SAFE_MARGIN * 2) / scaleFactor,
  );
  const preset = nextInstructionWindowSizePreset(
    logicalWidth,
    logicalHeight,
    availableLogicalWidth,
    availableLogicalHeight,
  );
  const desired = INSTRUCTION_WINDOW_SIZE_PRESETS[preset];
  const fitted = fitInstructionWindowBounds(
    { x: position.x, y: position.y, width: size.width, height: size.height },
    {
      x: monitor.workArea.position.x,
      y: monitor.workArea.position.y,
      width: monitor.workArea.size.width,
      height: monitor.workArea.size.height,
    },
    { width: desired.width * scaleFactor, height: desired.height * scaleFactor },
  );

  await instructionWindow.setSize(new PhysicalSize(fitted.width, fitted.height));
  await instructionWindow.setPosition(new PhysicalPosition(fitted.x, fitted.y));
  await invoke("plugin:window-state|save_window_state", {
    flags: WINDOW_STATE_POSITION_AND_SIZE,
  });
  return preset;
}

async function placeInstructionWindowSafely(
  instructionWindow: WebviewWindow,
  anchor: DictionaryAnchor | null = null,
) {
  // As for Ctrl+K, centre on the cursor and keep the viewer inside that monitor's work area.
  if (anchor) {
    const [anchorMonitor, anchorPosition, anchorSize] = await Promise.all([
      monitorFromPoint(anchor.x, anchor.y).catch(() => null),
      instructionWindow.outerPosition().catch(() => null),
      instructionWindow.outerSize().catch(() => null),
    ]);
    if (anchorMonitor && anchorPosition && anchorSize) {
      const geometry = resolveDictionaryWindowGeometry(
        anchoredDictionaryPosition(anchor, anchorSize),
        anchorSize,
        anchorMonitor,
      );
      if (
        geometry.size.width !== anchorSize.width ||
        geometry.size.height !== anchorSize.height
      ) {
        await instructionWindow.setSize(
          new PhysicalSize(geometry.size.width, geometry.size.height),
        );
      }
      if (geometry.position.x !== anchorPosition.x || geometry.position.y !== anchorPosition.y) {
        await instructionWindow.setPosition(
          new PhysicalPosition(geometry.position.x, geometry.position.y),
        );
      }
      return;
    }
  }

  const monitors = await availableMonitors();
  const fallbackMonitor = (await primaryMonitor()) ?? monitors[0];
  if (!fallbackMonitor) return;

  const [position, size] = await Promise.all([
    instructionWindow.outerPosition().catch(() => null),
    instructionWindow.outerSize().catch(() => null),
  ]);
  if (!position || !size) return;

  const currentMonitor = monitors.find((monitor) => {
    const bounds = monitorBounds(monitor);
    return (
      position.x < bounds.right &&
      position.x + size.width > bounds.left &&
      position.y < bounds.bottom &&
      position.y + size.height > bounds.top
    );
  });
  const monitor = currentMonitor ?? fallbackMonitor;
  const bounds = monitorBounds(monitor);
  const availableWidth = Math.max(1, bounds.right - bounds.left - SAFE_MARGIN * 2);
  const availableHeight = Math.max(1, bounds.bottom - bounds.top - SAFE_MARGIN * 2);
  const width = Math.min(size.width, availableWidth);
  const height = Math.min(size.height, availableHeight);

  if (width !== size.width || height !== size.height) {
    await instructionWindow.setSize(new PhysicalSize(width, height));
  }

  const maxX = Math.max(bounds.left + SAFE_MARGIN, bounds.right - width - SAFE_MARGIN);
  const maxY = Math.max(bounds.top + SAFE_MARGIN, bounds.bottom - height - SAFE_MARGIN);
  const x = Math.min(Math.max(position.x, bounds.left + SAFE_MARGIN), maxX);
  const y = Math.min(Math.max(position.y, bounds.top + SAFE_MARGIN), maxY);
  if (x !== position.x || y !== position.y || !currentMonitor) {
    await instructionWindow.setPosition(new PhysicalPosition(Math.round(x), Math.round(y)));
  }
}

async function restoreInstructionWindowBounds() {
  await invoke("plugin:window-state|restore_state", {
    label: INSTRUCTION_WINDOW_LABEL,
    flags: WINDOW_STATE_POSITION_AND_SIZE,
  });
}

async function showInstructionWindow(
  instructionWindow: WebviewWindow,
  focus: boolean,
  alreadyVisible: boolean,
) {
  if (focus) {
    await instructionWindow.setFocusable(true);
    await instructionWindow.show();
    await instructionWindow.unminimize();
    await instructionWindow.setFocus();
  } else {
    if (alreadyVisible) return;
    await instructionWindow.setFocusable(false);
    try {
      // A timer start should reveal the document without taking keyboard focus.
      // Raise it for the show only, then leave it pinned only if the user locked it.
      await instructionWindow.setAlwaysOnTop(true);
      try {
        await instructionWindow.show();
      } finally {
        if (!readInstructionFocusLock()) await instructionWindow.setAlwaysOnTop(false);
      }
    } finally {
      await instructionWindow.setFocusable(true);
    }
  }
  // v1.8.0 F5: a viewer that was hidden fades in (the page waits faded while hidden).
  if (!alreadyVisible) {
    await emitTo(INSTRUCTION_WINDOW_LABEL, INSTRUCTION_SHOWN_EVENT).catch(() => undefined);
  }
}

/** v1.8.0 F5: the viewer is hidden, not destroyed (× / Ctrl+W / the shortcut key / a click outside
    when unlocked), so the open document, its scroll and the tree stay for the next show. */
export async function hideInstructionWindow(instructionWindow: WebviewWindow): Promise<void> {
  await invoke("plugin:window-state|save_window_state", {
    flags: WINDOW_STATE_POSITION_AND_SIZE,
  }).catch(() => undefined);
  await instructionWindow.hide();
}

function waitForWindowCreated(instructionWindow: WebviewWindow): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      callback();
    };
    void instructionWindow.once("tauri://created", () => finish(resolve)).catch((error) => {
      finish(() => reject(error));
    });
    void instructionWindow
      .once<unknown>("tauri://error", (event) => {
        finish(() => reject(new Error(String(event.payload ?? "手順書ウィンドウを作成できません"))));
      })
      .catch((error) => finish(() => reject(error)));
  });
}

async function createReadyWaiter(timeoutMs = 10_000): Promise<{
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
  // Start the short grace period here, not in the hidden viewer whose timers can
  // be throttled. Never show a window that cannot receive open requests yet.
  let initializing = false;
  let timeoutId = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    rejectReady(new Error("手順書ウィンドウの準備がタイムアウトしました"));
  }, timeoutMs);
  const finish = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(timeoutId);
    resolveReady();
  };
  const listeners: Array<() => void> = [];
  const dispose = () => {
    window.clearTimeout(timeoutId);
    for (const stop of listeners) stop();
  };
  try {
    listeners.push(await listen(INSTRUCTION_READY_EVENT, finish));
    listeners.push(await listen(INSTRUCTION_INITIALIZING_EVENT, () => {
      if (settled || initializing) return;
      initializing = true;
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(finish, FIRST_CONTENT_WAIT_MS);
    }));
    return { promise, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

function instructionUrl(path?: string): string {
  const params = new URLSearchParams({ view: "instruction" });
  if (path) params.set("path", path);
  return `/?${params.toString()}`;
}

// Wait for the viewer's ready event before delivering another path. A second
// request can have a different file or focus policy, so keep both requests.
let opening: Promise<WebviewWindow> | undefined;
export function openInstructionWindow(options: InstructionWindowOpenOptions): Promise<WebviewWindow> {
  const open = () => openInstructionWindowInternal(options);
  const request = (opening ? opening.then(open, open) : open()).finally(() => {
    if (opening === request) opening = undefined;
  });
  opening = request;
  return request;
}

async function openInstructionWindowInternal({
  path,
  focus,
  anchor = null,
}: InstructionWindowOpenOptions): Promise<WebviewWindow> {
  const existing = await WebviewWindow.getByLabel(INSTRUCTION_WINDOW_LABEL);
  if (existing) {
    const alreadyVisible = await existing.isVisible();
    if (!alreadyVisible) await placeInstructionWindowSafely(existing, anchor);
    if (path) {
      await emitTo(INSTRUCTION_WINDOW_LABEL, INSTRUCTION_OPEN_EVENT, { path });
    }
    await showInstructionWindow(existing, focus, alreadyVisible);
    return existing;
  }

  // テスト用の起動では、WebView2 のデータもテスト用のフォルダに置く。
  const testProfileDataDir = await testProfileWebviewDataDir();
  const readyWaiter = await createReadyWaiter();
  const instructionWindow = new WebviewWindow(INSTRUCTION_WINDOW_LABEL, {
    url: instructionUrl(path),
    title: "Life Launcher 手順書ビューアー",
    width: INITIAL_WIDTH,
    height: INITIAL_HEIGHT,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    decorations: false,
    resizable: true,
    alwaysOnTop: readInstructionFocusLock(),
    focus: false,
    focusable: false,
    visible: false,
    ...(testProfileDataDir ? { dataDirectory: testProfileDataDir } : {}),
  });
  try {
    await Promise.all([waitForWindowCreated(instructionWindow), readyWaiter.promise]);
    // v1.8.0 G1: its own taskbar button (the instruction icon, pinnable on its own), named while it
    // is still hidden: Windows reads the name when the button first appears. A failure keeps the
    // viewer working under the main app's button.
    await invoke("prepare_instruction_taskbar_button").catch(() => undefined);
    await restoreInstructionWindowBounds();
    await placeInstructionWindowSafely(instructionWindow, anchor);
    await showInstructionWindow(instructionWindow, focus, false);
    return instructionWindow;
  } catch (error) {
    await instructionWindow.close().catch(() => undefined);
    throw error;
  } finally {
    readyWaiter.dispose();
  }
}

export async function resetInstructionWindowPosition(): Promise<void> {
  const instructionWindow = await openInstructionWindow({
    path: readLastInstructionPath() ?? undefined,
    focus: true,
  });
  const monitors = await availableMonitors();
  const monitor = (await primaryMonitor()) ?? monitors[0];
  if (!monitor) return;

  const bounds = monitorBounds(monitor);
  const width = Math.min(INITIAL_WIDTH, Math.max(MIN_WIDTH, bounds.right - bounds.left - SAFE_MARGIN * 2));
  const height = Math.min(
    INITIAL_HEIGHT,
    Math.max(MIN_HEIGHT, bounds.bottom - bounds.top - SAFE_MARGIN * 2),
  );
  const x = bounds.left + Math.max(SAFE_MARGIN, Math.round((bounds.right - bounds.left - width) / 2));
  const y = bounds.top + Math.max(SAFE_MARGIN, Math.round((bounds.bottom - bounds.top - height) / 2));
  await instructionWindow.setSize(new PhysicalSize(width, height));
  await instructionWindow.setPosition(new PhysicalPosition(x, y));
  await invoke("plugin:window-state|save_window_state", {
    flags: WINDOW_STATE_POSITION_AND_SIZE,
  });
}

/** v1.8.0 F5: the shortcut key, like the dictionary's. A viewer in front with the focus is hidden
    (through its close request, so unsaved edits are asked about first); otherwise it comes forward
    with the focus. A hidden viewer comes out at the anchor; a new one opens the last document. */
async function toggleInstructionWindowInternal(): Promise<void> {
  const existing = await WebviewWindow.getByLabel(INSTRUCTION_WINDOW_LABEL);
  if (!existing) {
    await openInstructionWindow({
      path: readLastInstructionPath() ?? undefined,
      focus: true,
      anchor: await shortcutCursorPosition(),
    });
    return;
  }
  const [visible, focused] = await Promise.all([existing.isVisible(), existing.isFocused()]);
  if (visible && focused) {
    await existing.close();
    return;
  }
  await openInstructionWindow({
    focus: true,
    anchor: visible ? null : await shortcutCursorPosition(),
  });
}

export function toggleInstructionWindow(): Promise<void> {
  if (toggleInFlight) return toggleInFlight;
  const requestedAt = Date.now();
  if (requestedAt - lastToggleRequestAt < TOGGLE_EVENT_DEDUPLICATION_MS) {
    return Promise.resolve();
  }
  lastToggleRequestAt = requestedAt;
  toggleInFlight = toggleInstructionWindowInternal().finally(() => {
    toggleInFlight = null;
  });
  return toggleInFlight;
}
