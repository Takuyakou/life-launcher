import React from "react";
import ReactDOM from "react-dom/client";
import { MotionConfig } from "motion/react";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-jp";
import { getSoftwareResetRecoveryForBoot } from "./app/softwareReset";
import { installNativeContextMenuGuard } from "./contextMenuGuard";
import { installSelectPickerKeyGuard } from "./selectPickerKeyGuard";
import { TooltipLayer } from "./tooltip/TooltipLayer";
import { isDictionaryView, isInstructionView, isMiniModeView } from "./app/miniWindow";
import { startLandscape } from "./useLandscape";
import "./styles.css";

// Start just this window's import alongside the boot probe, before the first React render.
function lazyWindow(module: Promise<{ default: React.ComponentType }>, fallback: React.ReactNode) {
  const View = React.lazy(() => module);
  return (
    <React.Suspense fallback={fallback}>
      <View />
    </React.Suspense>
  );
}

function loadWindow() {
  if (isDictionaryView()) {
    return lazyWindow(
      import("./components/DictionaryWindow").then(({ DictionaryWindow }) => ({ default: DictionaryWindow })),
      <main className="dictionaryWindowLoading">辞書を準備しています</main>,
    );
  }
  if (isInstructionView()) {
    return lazyWindow(
      import("./components/InstructionViewer").then(({ InstructionViewer }) => ({ default: InstructionViewer })),
      <main className="instructionLoading">手順書を準備しています</main>,
    );
  }
  return lazyWindow(import("./App"), null);
}

const view = loadWindow();

if (!isMiniModeView() && !isInstructionView() && !isDictionaryView()) {
  // Start the probe before React renders. DashboardApp consumes the same promise
  // and reports any recovery error before opening the settings file.
  void getSoftwareResetRecoveryForBoot().catch(() => undefined);
  startLandscape();
}

// React やアプリのキー処理より先に付ける(window の capture の最初)。
installSelectPickerKeyGuard();
// v1.6.6: no WebView right-click menu where the app has none (text boxes and selected text keep it).
installNativeContextMenuGuard();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      {view}
      {/* v1.6.5 PR 3.6: the app's own tooltip, one per window (src/tooltip/). */}
      <TooltipLayer />
    </MotionConfig>
  </React.StrictMode>,
);
