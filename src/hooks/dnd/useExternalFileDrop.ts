import { useCallback, useEffect, useRef, type DragEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { enableMainShellDrop, readImportJson, resolveDropItem, undoImport } from "../../tauri";
import { DEFAULT_BUTTON_GROUP } from "../../constants";
import { ACTION_DRAG_TYPE, OVERLAY_PAGE_DRAG_TYPE } from "../../app/constants";
import { dropPositionToCss, firstDroppedUrl } from "../../app/helpers";
import type { MainShellDropEvent } from "../../app/dashboardTypes";
import type { DropResolveInput, ImportCommitResponse } from "../../types";
import type { DashboardDragAndDropDeps } from "./shared";

/** Drops from outside the app: files, links and the recycle bin, the drop dialog and the import dialog. */
export function useExternalFileDrop(deps: DashboardDragAndDropDeps) {
  const { actions, refs, setters, state } = deps;
  const { commitServerConfig, showToast } = actions;
  const { dragPathsRef, importOpenerRef, lastDropRef } = refs;
  const {
    setActionDragId,
    setDragActive,
    setDropOpening,
    setImportDialogOpen,
    setImportInitialError,
    setImportInitialText,
    setJsonDrop,
    setOverlayPageDragId,
  } = setters;
  const { config, groupNames, overlayPages } = state;

  const mainDropStateRef = useRef({
    config,
    groupNames,
    overlayPages,
  });
  mainDropStateRef.current = {
    config,
    groupNames,
    overlayPages,
  };

  const openDropDialog = useCallback(
    async (input: DropResolveInput, suggestedLabel?: string | null) => {
      const state = mainDropStateRef.current;
      if (!state.config) return;
      try {
        const draft = await resolveDropItem(
          input.kind === "url" ? { ...input, suggestedLabel } : input,
        );
        setDropOpening({
          builderKind: null,
          draft: {
            ...draft,
            label: draft.label,
            group: draft.group?.trim() || state.groupNames[0] || DEFAULT_BUTTON_GROUP,
            groupMode: state.groupNames.length > 0 ? "existing" : "new",
            existingGroup: draft.group?.trim() || state.groupNames[0] || DEFAULT_BUTTON_GROUP,
            newGroup: "",
            showInSidebar: true,
            showInOverlay: true,
            overlayPageId: null,
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        showToast("error", `登録できません: ${message}`);
      }
    },
    [setDropOpening, showToast],
  );

  const handleDroppedPaths = useCallback(
    async (paths: string[]) => {
      setDragActive(false);
      const first = paths[0];
      if (first === undefined) return;
      if (paths.length > 1) {
        showToast("warn", "複数ドロップ時は先頭の1件だけ登録します");
      }
      await openDropDialog({ kind: "path", value: first });
    },
    [openDropDialog, setDragActive, showToast],
  );

  const dropSideFromPosition = useCallback(
    (position: { x: number; y: number }): "main" | "sidebar" | null => {
      const element = document.elementFromPoint(position.x, position.y);
      if (element?.closest(".sidebar")) return "sidebar";
      if (element?.closest(".mainPanel")) return "main";
      return null;
    },
    [],
  );

  const dropModalOpen = useCallback(
    () => Boolean(document.querySelector('.modalBackdrop:not([data-exiting="true"])')),
    [],
  );

  const openImportDialog = useCallback(
    (text: string, error: string | null = null, opener?: HTMLElement | null) => {
      importOpenerRef.current =
        opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setImportInitialText(text);
      setImportInitialError(error);
      setImportDialogOpen(true);
    },
    [importOpenerRef, setImportDialogOpen, setImportInitialError, setImportInitialText],
  );

  const closeImportDialog = useCallback(() => {
    setImportDialogOpen(false);
    const opener = importOpenerRef.current;
    importOpenerRef.current = null;
    window.requestAnimationFrame(() => opener?.focus({ preventScroll: true }));
  }, [importOpenerRef, setImportDialogOpen]);

  const handleImported = useCallback(
    (response: ImportCommitResponse) => {
      commitServerConfig(response.config);
      closeImportDialog();
      const counts = response.preview.counts;
      const total = counts.newProjects + counts.existingProjects + counts.nextSteps + counts.wishes;
      showToast("ok", `${total}件を取り込みました`, {
        detail: counts.rejected > 0 ? `${counts.rejected}件は取り込めませんでした` : undefined,
        actionLabel: "元に戻す",
        onAction: async () => {
          try {
            const undone = await undoImport(response.importId, response.fingerprint);
            commitServerConfig(undone.config);
            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            showToast("warn", message.replace(/^changed:/, ""));
            return false;
          }
        },
      });
    },
    [closeImportDialog, commitServerConfig, showToast],
  );

  const claimDrop = useCallback(
    (paths: string[]) => {
      const signature = paths.join("\u0000");
      const now = Date.now();
      if (
        lastDropRef.current &&
        lastDropRef.current.signature === signature &&
        now - lastDropRef.current.at < 1000
      ) {
        return false;
      }
      lastDropRef.current = { signature, at: now };
      return true;
    },
    [lastDropRef],
  );

  const handleDropAt = useCallback(
    async (paths: string[], cssPosition: { x: number; y: number } | null) => {
      setDragActive(false);
      setJsonDrop(null);
      if (paths.length === 0) return;
      if (!claimDrop(paths)) return;
      const modalOpen = dropModalOpen();
      const side = cssPosition ? dropSideFromPosition(cssPosition) : null;
      const first = paths[0];
      if (
        paths.length === 1 &&
        first !== undefined &&
        /\.json$/i.test(first) &&
        side === "main" &&
        !modalOpen
      ) {
        try {
          const text = await readImportJson(first);
          openImportDialog(text);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          openImportDialog("", message);
        }
        return;
      }
      await handleDroppedPaths(paths);
    },
    [
      claimDrop,
      dropModalOpen,
      dropSideFromPosition,
      handleDroppedPaths,
      openImportDialog,
      setDragActive,
      setJsonDrop,
    ],
  );

  const openRecycleBinDropDialog = useCallback(() => {
    const state = mainDropStateRef.current;
    // V170 A3: always the Drop Register (builderKind null). Before A3 the builder kind left over
    // from an Escape-closed Button Builder could show here.
    setDropOpening({
      builderKind: null,
      draft: {
        label: "ごみ箱",
        group: state.groupNames[0] ?? DEFAULT_BUTTON_GROUP,
        groupMode: state.groupNames.length > 0 ? "existing" : "new",
        existingGroup: state.groupNames[0] ?? DEFAULT_BUTTON_GROUP,
        newGroup: "",
        iconSource: null,
        action: {
          type: "open_shell_special",
          payload: { item: "recycle_bin" },
        },
        source: "Windowsデスクトップのごみ箱",
        showInSidebar: true,
        showInOverlay: true,
        overlayPageId: null,
      },
    });
  }, [setDropOpening]);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | undefined;

    listen<MainShellDropEvent>("main-shell-drop-result", (event) => {
      if (!mounted || event.payload.windowLabel !== "main") return;
      if (event.payload.stage === "error") {
        setDragActive(false);
        showToast("error", `D&Dを初期化できません: ${event.payload.message}`);
        return;
      }
      if (event.payload.stage === "dragEnter" || event.payload.stage === "dragOver") {
        const isJson =
          event.payload.paths.length === 1 && /\.json$/i.test(event.payload.paths[0] ?? "");
        if (isJson && event.payload.position && !dropModalOpen()) {
          setDragActive(false);
          setJsonDrop(dropSideFromPosition(dropPositionToCss(event.payload.position)));
        } else {
          setJsonDrop(null);
          setDragActive(true);
        }
        return;
      }
      if (event.payload.stage === "dragLeave") {
        setDragActive(false);
        setJsonDrop(null);
        return;
      }

      setDragActive(false);
      setJsonDrop(null);
      if (event.payload.paths.length > 0) {
        void handleDropAt(
          event.payload.paths,
          event.payload.position ? dropPositionToCss(event.payload.position) : null,
        );
        return;
      }
      if (event.payload.url) {
        void openDropDialog({ kind: "url", value: event.payload.url }, event.payload.label);
        return;
      }
      if (event.payload.shellSpecial === "recycle_bin") {
        openRecycleBinDropDialog();
      }
    })
      .then((dispose) => {
        if (mounted) {
          unlisten = dispose;
          void enableMainShellDrop().catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            showToast("error", `D&Dを初期化できません: ${message}`);
          });
        } else {
          dispose();
        }
      })
      .catch(() => undefined);

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [
    dropModalOpen,
    dropSideFromPosition,
    handleDropAt,
    openDropDialog,
    openRecycleBinDropDialog,
    setDragActive,
    setJsonDrop,
    showToast,
  ]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let mounted = true;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter") {
          dragPathsRef.current = payload.paths;
          const isJson = payload.paths.length === 1 && /\.json$/i.test(payload.paths[0] ?? "");
          if (isJson && !dropModalOpen()) {
            setDragActive(false);
            setJsonDrop(dropSideFromPosition(dropPositionToCss(payload.position)));
          } else {
            setJsonDrop(null);
            setDragActive(true);
          }
        } else if (payload.type === "over") {
          const paths = dragPathsRef.current;
          const isJson = paths.length === 1 && /\.json$/i.test(paths[0] ?? "");
          if (isJson && !dropModalOpen()) {
            setDragActive(false);
            setJsonDrop(dropSideFromPosition(dropPositionToCss(payload.position)));
          } else {
            setJsonDrop(null);
            setDragActive(true);
          }
        } else if (payload.type === "leave") {
          dragPathsRef.current = [];
          setDragActive(false);
          setJsonDrop(null);
        } else if (payload.type === "drop") {
          dragPathsRef.current = [];
          void handleDropAt(payload.paths, dropPositionToCss(payload.position));
        }
      })
      .then((dispose) => {
        if (mounted) {
          unlisten = dispose;
        } else {
          dispose();
        }
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        showToast("error", `D&Dを初期化できません: ${message}`);
      });

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [
    dragPathsRef,
    dropModalOpen,
    dropSideFromPosition,
    handleDropAt,
    setDragActive,
    setJsonDrop,
    showToast,
  ]);

  const handleDomDragOver = (event: DragEvent<HTMLElement>) => {
    if (
      event.dataTransfer.types.includes(ACTION_DRAG_TYPE) ||
      event.dataTransfer.types.includes(OVERLAY_PAGE_DRAG_TYPE)
    ) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    setJsonDrop(null);
    setDragActive(true);
  };

  // v2.0.1 R2 (敵対的レビュー H-16): a drag that leaves the window without dropping (a link from
  // the browser passed over it) clears the drop look; moving between parts inside does not.
  const handleDomDragLeave = (event: DragEvent<HTMLElement>) => {
    if (dragLeftElement(event)) {
      setDragActive(false);
      setJsonDrop(null);
    }
  };

  const handleDomDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    setJsonDrop(null);

    if (event.dataTransfer.types.includes(ACTION_DRAG_TYPE)) {
      setActionDragId(null);
      return;
    }
    if (event.dataTransfer.types.includes(OVERLAY_PAGE_DRAG_TYPE)) {
      setOverlayPageDragId(null);
      return;
    }

    const text =
      event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain");
    const url = firstDroppedUrl(text);
    if (!url) return;
    try {
      const dropped = new URL(url);
      if (
        dropped.origin === window.location.origin ||
        dropped.hostname === "tauri.localhost" ||
        dropped.hostname === "asset.localhost"
      ) {
        return;
      }
    } catch {
      return;
    }

    void openDropDialog({ kind: "url", value: url });
  };

  return {
    closeImportDialog,
    handleDomDragLeave,
    handleDomDragOver,
    handleDomDrop,
    handleImported,
    openImportDialog,
  };
}

/** v2.0.1 R2 (H-16): true when a drag left `currentTarget` (not just moved to a part inside it). */
export function dragLeftElement(event: {
  currentTarget: EventTarget | null;
  relatedTarget: EventTarget | null;
}): boolean {
  const related = event.relatedTarget;
  const current = event.currentTarget;
  if (!(related instanceof Node) || !(current instanceof Node)) return true;
  return !current.contains(related);
}
