import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

// v1.6.6: the window's own minimize / maximize / close, shared by the three buttons at the top
// right (WindowControls) and the top bar's right-click menu, so both always do the same thing.
// In a browser (screenshot tests, the web preview) they do nothing.

export function minimizeCurrentWindow(): void {
  if (!isTauri()) return;
  void getCurrentWindow()
    .minimize()
    .catch(() => undefined);
}

export function toggleMaximizeCurrentWindow(): void {
  if (!isTauri()) return;
  void getCurrentWindow()
    .toggleMaximize()
    .catch(() => undefined);
}

export function closeCurrentWindow(): void {
  if (!isTauri()) return;
  // 閉じる要求にする(CloseRequested / onCloseRequested を通る)。
  // hide() や destroy() は使わない。
  void getCurrentWindow()
    .close()
    .catch(() => undefined);
}

export async function isCurrentWindowMaximized(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}
