import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { dialogOpener } from "../app/menuFocusReturn";
import type { ContextMenuState } from "../app/dashboardTypes";
import type { SharedDeps } from "./sharedDeps";

export interface ModalsAndFocusDeps
  extends Pick<
    SharedDeps,
    "activeView" | "completionPrompt" | "config" | "confirmDialog" | "earlyStop" | "helpGuideOpen"
  > {
  contextMenu: ContextMenuState | null;
  dismissNonCriticalModal: () => void;
  hasDismissibleModal: boolean;
  openSearchRef: MutableRefObject<() => void>;
  /** Set by SearchPaletteHost on every render (V170 A1); read here at key time. */
  searchOpenRef: MutableRefObject<boolean>;
  setHelpGuideOpen: Dispatch<SetStateAction<boolean>>;
}

export function useModalsAndFocus(deps: ModalsAndFocusDeps) {
  const {
    activeView,
    completionPrompt,
    config,
    confirmDialog,
    contextMenu,
    dismissNonCriticalModal,
    earlyStop,
    hasDismissibleModal,
    helpGuideOpen,
    openSearchRef,
    searchOpenRef,
    setHelpGuideOpen,
  } = deps;

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        // v1.8.0 E3 (敵対的レビュー M-8): Escape that cancels a Japanese conversion closes nothing.
        event.isComposing ||
        event.keyCode === 229 ||
        completionPrompt ||
        confirmDialog ||
        earlyStop ||
        !hasDismissibleModal
      )
        return;
      event.preventDefault();
      dismissNonCriticalModal();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [completionPrompt, confirmDialog, earlyStop, dismissNonCriticalModal, hasDismissibleModal]);

  // P10-03: Ctrl+F opens the search window from the main window (the dictionary and the
  // instruction viewer keep their own handling).
  useEffect(() => {
    const openOnCtrlF = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "f" || !event.ctrlKey) return;
      if (event.altKey || event.metaKey || event.shiftKey) return;
      if (event.repeat) return;
      if (event.isComposing || event.keyCode === 229) return;
      // The main window always swallows Ctrl+F, even when the search window cannot open
      // (a dialog or a menu is up): WebView2's own find bar must never come up. Only the
      // Japanese conversion case above is left alone.
      event.preventDefault();
      if (activeView !== "main") return;
      if (completionPrompt || confirmDialog || earlyStop) return;
      if (contextMenu) return;
      if (hasDismissibleModal && !searchOpenRef.current) return;
      openSearchRef.current();
    };
    window.addEventListener("keydown", openOnCtrlF, true);
    return () => window.removeEventListener("keydown", openOnCtrlF, true);
  }, [
    activeView,
    completionPrompt,
    confirmDialog,
    contextMenu,
    earlyStop,
    hasDismissibleModal,
    openSearchRef,
    searchOpenRef,
  ]);
  // P10-02: F1 opens the guide from the main window. It stays out of the way when a dialog or a
  // menu is open, while Japanese input is composing, or when the dictionary key is exactly F1.
  useEffect(() => {
    const openGuideOnF1 = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "F1") return;
      if (event.isComposing || event.keyCode === 229) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (activeView !== "main") return;
      if (hasDismissibleModal || completionPrompt || confirmDialog || earlyStop) return;
      if (contextMenu) return;
      const launcherKey = (config?.settings.launcherHotkey ?? "").trim().toUpperCase();
      if (launcherKey === "F1") return;
      event.preventDefault();
      setHelpGuideOpen(true);
    };
    window.addEventListener("keydown", openGuideOnF1);
    return () => window.removeEventListener("keydown", openGuideOnF1);
  }, [
    activeView,
    completionPrompt,
    config?.settings.launcherHotkey,
    confirmDialog,
    contextMenu,
    earlyStop,
    hasDismissibleModal,
    setHelpGuideOpen,
  ]);

  // Keep the original opener for the entire modal stack. Opening the guide from
  // Settings only suspends its Tab trap, even while the guide module is loading.
  useEffect(() => {
    if (confirmDialog || earlyStop || (!hasDismissibleModal && !completionPrompt)) return;
    const opener = dialogOpener();
    return () => opener?.focus();
  }, [completionPrompt, confirmDialog, earlyStop, hasDismissibleModal]);

  useEffect(() => {
    if (confirmDialog || earlyStop || helpGuideOpen || (!hasDismissibleModal && !completionPrompt)) return;

    const topBackdrop = () => {
      const surfaces = document.querySelectorAll<HTMLElement>(
        '.modalBackdrop:not([data-exiting="true"])',
      );
      return surfaces.item(surfaces.length - 1);
    };
    const topSurface = () => topBackdrop()?.querySelector<HTMLElement>("section") ?? null;
    const focusableInside = (surface: HTMLElement) =>
      Array.from(
        surface.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
    const focusWhenReady = () => {
      const backdrop = topBackdrop();
      if (backdrop?.hasAttribute("data-dialog-pending")) {
        focusFrame = window.requestAnimationFrame(focusWhenReady);
        return;
      }
      const surface = backdrop?.querySelector<HTMLElement>("section");
      if (!surface || surface.contains(document.activeElement)) return;
      if (surface.hasAttribute("data-initial-focus")) {
        surface.focus();
        return;
      }
      (
        surface.querySelector<HTMLElement>("[data-initial-focus]:not([disabled])") ??
        focusableInside(surface)[0] ??
        surface
      ).focus();
    };
    // A timer can raise the window asynchronously. Don't leave the previous
    // control active for an extra frame when the countdown ends.
    let focusFrame: number | undefined;
    if (completionPrompt) focusWhenReady();
    else focusFrame = window.requestAnimationFrame(focusWhenReady);
    const trapFocus = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const surface = topSurface();
      if (!surface) return;
      const controls = focusableInside(surface);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first || !last) {
        event.preventDefault();
        surface.focus();
        return;
      }
      if (!surface.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", trapFocus, true);
    return () => {
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", trapFocus, true);
    };
  }, [
    completionPrompt,
    confirmDialog,
    earlyStop,
    hasDismissibleModal,
    helpGuideOpen,
  ]);

}
