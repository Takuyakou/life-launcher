import { useEffect, type Dispatch, type SetStateAction } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadTestProfileInfo, type TestProfileInfo } from "../tauri";
import { focusDictionaryWindowIfVisible } from "../dictionaryWindow";

export interface BootstrapAndSubscriptionsDeps {
  dictionaryLocked: boolean;
  dictionaryVisible: boolean;
  setTestProfile: Dispatch<SetStateAction<TestProfileInfo | null>>;
}

export function useBootstrapAndSubscriptions(deps: BootstrapAndSubscriptionsDeps) {
  const {
    dictionaryLocked,
    dictionaryVisible,
    setTestProfile,
  } = deps;

  useEffect(() => {
    void loadTestProfileInfo()
      .then(setTestProfile)
      .catch(() => undefined);
  }, [setTestProfile]);

  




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
      void focusDictionaryWindowIfVisible();
    });
    return () => {
      disposed = true;
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [dictionaryLocked, dictionaryVisible]);

}
