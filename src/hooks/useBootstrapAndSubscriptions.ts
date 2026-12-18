import { useEffect, type Dispatch, type SetStateAction } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { loadTestProfileInfo, type TestProfileInfo } from "../tauri";
import { DICTIONARY_WINDOW_LABEL, focusDictionaryWindowIfVisible } from "../dictionaryWindow";

export interface BootstrapAndSubscriptionsDeps {
  setDictionaryVisible: Dispatch<SetStateAction<boolean>>;
  setDictionaryLocked: Dispatch<SetStateAction<boolean>>;
  dictionaryLocked: boolean;
  dictionaryVisible: boolean;
  mainAlwaysOnTop: boolean | undefined;
  setTestProfile: Dispatch<SetStateAction<TestProfileInfo | null>>;
}

export function useBootstrapAndSubscriptions(deps: BootstrapAndSubscriptionsDeps) {
  const {
    dictionaryLocked,
    dictionaryVisible,
    setDictionaryVisible,
    setDictionaryLocked,
    mainAlwaysOnTop,
    setTestProfile,
  } = deps;

  useEffect(() => {
    void loadTestProfileInfo()
      .then(setTestProfile)
      .catch(() => undefined);
  }, [setTestProfile]);

  // Only main needs the native permission. On Windows, demoting an owned window
  // also demotes its owner, so a pinned main window must keep its dictionary above it.
  useEffect(() => {
    if (!dictionaryVisible || mainAlwaysOnTop === undefined) return;
    let disposed = false;
    void WebviewWindow.getByLabel(DICTIONARY_WINDOW_LABEL)
      .then(async (dictionary) => {
        if (!disposed) await dictionary?.setAlwaysOnTop(dictionaryLocked || mainAlwaysOnTop);
      })
      .catch((error) => console.error("辞書の最前面表示を変更できません", error));
    return () => {
      disposed = true;
    };
  }, [dictionaryLocked, dictionaryVisible, mainAlwaysOnTop]);

  




  useEffect(() => {
    if (!dictionaryVisible || !dictionaryLocked) return;
    const shell = document.querySelector<HTMLElement>(".appShell");
    if (!shell) return;
    const children = Array.from(shell.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        !child.classList.contains("dictionaryMainScrim") &&
        child.tagName !== "A",
    );
    for (const child of children) child.setAttribute("inert", "");
    return () => {
      for (const child of children) child.removeAttribute("inert");
    };
  }, [dictionaryLocked, dictionaryVisible]);

  useEffect(() => {
    if (!dictionaryVisible || !dictionaryLocked) return;
    let disposed = false;
    const unlistenPromise = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (!focused || disposed) return;
      void focusDictionaryWindowIfVisible().then((focused) => {
        if (disposed || focused) return;
        setDictionaryVisible(false);
        setDictionaryLocked(false);
      }).catch((error) => console.warn("Could not check dictionary visibility", error));
    });
    return () => {
      disposed = true;
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [dictionaryLocked, dictionaryVisible, setDictionaryVisible, setDictionaryLocked]);

}
