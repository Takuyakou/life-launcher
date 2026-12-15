import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { Dispatch, DragEvent, MutableRefObject, SetStateAction } from "react";
import { useCallback, useEffect } from "react";
import { DEFAULT_BUTTON_GROUP } from "../../constants";
import { overlayPageIdFromKey } from "../../overlayPages";
import { enableMainShellDrop, resolveDropItem } from "../../tauri";
import type { AppConfig, DropButtonDraft, DropResolveInput, LauncherButton } from "../../types";
import type { MainShellDropEvent } from "../../app/dashboardTypes";
import {
  PAGE_DRAG_TYPE,
  valueOf,
  iconFor,
  groupsOf,
  buttonId,
  firstUrl,
} from "./dictionaryItemModel";
import { dragLeftElement } from "../../hooks/dnd/useExternalFileDrop";

type UseDictionaryFileDropInput = {
  showRegisteredButton: (buttonId: string) => void;
  setDragActive: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  configRef: MutableRefObject<AppConfig | null>;
  selectedPageKeyRef: MutableRefObject<string>;
  searchActiveRef: MutableRefObject<boolean>;
  recentDropRef: MutableRefObject<{ key: string; at: number } | null>;
  showStatus: (message: string | null) => void;
  /** v2.0.1 R2 (M-31): a save built from the settings as they are when its turn comes. */
  persistFromLatest: (
    build: (latest: AppConfig) => AppConfig | null,
    message: string | null,
  ) => Promise<boolean>;
};

/** Files, folders and URLs dropped on the dictionary from the OS (and the recycle bin). */
export function useDictionaryFileDrop({
  showRegisteredButton,
  setDragActive,
  setError,
  configRef,
  selectedPageKeyRef,
  searchActiveRef,
  recentDropRef,
  showStatus,
  persistFromLatest,
}: UseDictionaryFileDropInput) {
  const currentDropPage = useCallback(() => {
    if (searchActiveRef.current) return null;
    const current = configRef.current;
    const pageId = overlayPageIdFromKey(selectedPageKeyRef.current);
    return pageId && current?.overlayPages?.some((page) => page.id === pageId) ? pageId : null;
  }, [configRef, searchActiveRef, selectedPageKeyRef]);
  const claimDrop = useCallback(
    (key: string) => {
      const now = Date.now();
      const previous = recentDropRef.current;
      if (previous?.key === key && now - previous.at < 1000) return false;
      recentDropRef.current = { key, at: now };
      return true;
    },
    [recentDropRef],
  );
  // V165 PR 3.12: a drop registers at once, in the dictionary only (not the sidebar), on the page
  // that is open (「未分類」 from 「すべて」 or a search). No dialog and no "registered" line: the
  // new tile is selected and scrolled into view. The name can be changed later with 編集.
  const registerDropped = useCallback(
    async (draft: DropButtonDraft) => {
      // v2.0.1 R2 (敵対的レビュー M-31): built when its turn comes, so drops made one after another
      // each find the item before them (and the duplicate check sees it too).
      let existing: LauncherButton | null = null;
      let added: LauncherButton | null = null;
      const saved = await persistFromLatest((current) => {
        const sameTarget = current.buttons.find((button) => {
          const only = button.actions[0];
          return (
            button.showInOverlay !== false &&
            button.actions.length === 1 &&
            only !== undefined &&
            only.type === draft.action.type &&
            valueOf(only).trim().toLocaleLowerCase() ===
              valueOf(draft.action).trim().toLocaleLowerCase()
          );
        });
        if (sameTarget) {
          existing = sameTarget;
          return null;
        }
        const label = draft.label.trim() || "名前のない項目";
        const group = draft.group?.trim() || groupsOf(current)[0] || DEFAULT_BUTTON_GROUP;
        const pageId = currentDropPage();
        const button: LauncherButton = {
          id: buttonId(label, current.buttons),
          label,
          icon: iconFor(draft.action),
          iconSource: draft.iconSource ?? undefined,
          group: group !== DEFAULT_BUTTON_GROUP ? group : undefined,
          showInSidebar: false,
          showInOverlay: true,
          overlayPageId: pageId ?? undefined,
          aliases: [],
          actions: [draft.action],
        };
        added = button;
        const nextGroups =
          group !== DEFAULT_BUTTON_GROUP && !current.groups.includes(group)
            ? [...current.groups, group]
            : current.groups;
        return { ...current, groups: nextGroups, buttons: [...current.buttons, button] };
      }, null);
      const already = existing as LauncherButton | null;
      if (already) {
        showRegisteredButton(already.id);
        showStatus(`「${already.label}」はもう辞書にあります`);
        return;
      }
      const registered = added as LauncherButton | null;
      if (saved && registered) showRegisteredButton(registered.id);
    },
    [currentDropPage, persistFromLatest, showRegisteredButton, showStatus],
  );
  const openDrop = useCallback(
    async (input: DropResolveInput, suggestedLabel?: string | null) => {
      const current = configRef.current;
      const key = `${input.kind}:${input.value.trim().toLocaleLowerCase()}`;
      if (!current || !claimDrop(key)) return;
      setError(null);
      try {
        const draft = await resolveDropItem(
          input.kind === "url" ? { ...input, suggestedLabel } : input,
        );
        await registerDropped(draft);
      } catch (cause) {
        setError(`登録できません: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    },
    [claimDrop, configRef, registerDropped, setError],
  );
  const droppedPaths = useCallback(
    (paths: string[]) => {
      setDragActive(false);
      if (paths.length > 1) { setError("登録するファイルを1つずつドロップしてください"); return; }
      if (paths[0]) void openDrop({ kind: "path", value: paths[0] });
    },
    [openDrop, setDragActive, setError],
  );
  const recycleBin = useCallback(() => {
    if (!configRef.current || !claimDrop("shell:recycle_bin")) return;
    setError(null);
    void registerDropped({
      label: "ごみ箱",
      group: null,
      iconSource: null,
      action: { type: "open_shell_special", payload: { item: "recycle_bin" } },
      source: "Windowsデスクトップのごみ箱",
    }).catch((cause) =>
      setError(`登録できません: ${cause instanceof Error ? cause.message : String(cause)}`),
    );
  }, [claimDrop, configRef, registerDropped, setError]);
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    listen<MainShellDropEvent>("main-shell-drop-result", (event) => {
      const payload = event.payload;
      if (!alive || payload.windowLabel !== "dictionary") return;
      // V165 PR 4a.4: only a real drop registers. `dragOver` used to fall into the old catch-all
      // `else` and registered the file on every move over the window (the "already in the
      // dictionary" line while the mouse was still dragging).
      if (payload.stage === "error") {
        setDragActive(false);
        setError(`D&Dを初期化できません: ${payload.message}`);
      } else if (payload.stage === "dragEnter" || payload.stage === "dragOver") {
        setDragActive(true);
      } else if (payload.stage === "dragLeave") {
        setDragActive(false);
      } else if (payload.stage === "drop") {
        setDragActive(false);
        if (payload.paths.length) droppedPaths(payload.paths);
        else if (payload.url) void openDrop({ kind: "url", value: payload.url }, payload.label);
        else if (payload.shellSpecial === "recycle_bin") recycleBin();
      }
    })
      .then((dispose) => {
        if (!alive) return dispose();
        unlisten = dispose;
        void enableMainShellDrop().catch((cause) =>
          setError(
            `D&Dを初期化できません: ${cause instanceof Error ? cause.message : String(cause)}`,
          ),
        );
      })
      .catch((cause) =>
        setError(
          `D&Dを初期化できません: ${cause instanceof Error ? cause.message : String(cause)}`,
        ),
      );
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [droppedPaths, openDrop, recycleBin, setDragActive, setError]);
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") setDragActive(true);
        else if (event.payload.type === "leave") setDragActive(false);
        else if (event.payload.type === "drop") droppedPaths(event.payload.paths);
      })
      .then((dispose) => (alive ? (unlisten = dispose) : dispose()))
      .catch(() => undefined);
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [droppedPaths, setDragActive]);
  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return;
    event.preventDefault();
    setDragActive(true);
  };
  // v2.0.1 R2 (敵対的レビュー H-16): a drag that leaves the dictionary without dropping clears the
  // drop look (left on, it also kept the dictionary taking the focus back).
  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    if (dragLeftElement(event)) setDragActive(false);
  };
  const onDrop = (event: DragEvent<HTMLElement>) => {
    if (event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    const url = firstUrl(
      event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain"),
    );
    if (url) void openDrop({ kind: "url", value: url });
  };

  return {
    onDragLeave,
    onDragOver,
    onDrop,
  };
}
