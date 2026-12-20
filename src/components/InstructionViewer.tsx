import { emit, listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { UiIcon } from "./UiIcon";
import { EmptyHint } from "./EmptyState";
import { WindowControls } from "./WindowControls";
import { InstructionOutline } from "./InstructionOutline";
import { InstructionBook } from "./InstructionBook";
import { isInstructionBookName } from "../instructionBook";
import { installFocusModalityTracking } from "../focusModality";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { springCollapse } from "../motion";
import { WindowLockButton } from "./WindowLockButton";
import {
  INSTRUCTION_OPEN_EVENT,
  INSTRUCTION_INITIALIZING_EVENT,
  INSTRUCTION_READY_EVENT,
  INSTRUCTION_SHOWN_EVENT,
  hideInstructionWindow,
  readInstructionFocusLock,
  writeInstructionFocusLock,
  cycleInstructionWindowSize,
  type InstructionOpenRequest,
  readInstructionSidebarCollapsed,
  readInstructionSidebarWidth,
  writeLastInstructionPath,
  writeInstructionSidebarCollapsed,
  writeInstructionSidebarWidth,
} from "../instructionWindow";
import { renderSafeHtml, renderSafeMarkdown } from "../markdown";
import { currentMhtmlLimits } from "../mhtml/limits";
import { MhtmlError, type MhtmlErrorCode } from "../mhtml/parseMhtml";
import { renderMhtmlDocument } from "../mhtml/renderMhtml";
import {
  chooseInstructionRoot,
  executeActions,
  instructionAssetBaseUrl,
  loadConfig,
  loadInstructionRootListing,
  listenForConfigChanges,
  openInstructionFolder,
  openInstructionInDefaultEditor,
  readClipCollection,
  readInstruction,
  readInstructionBytes,
  readInstructionInfo,
  releaseInstructionBooks,
  writeInstruction,
} from "../tauri";
import { useClipRemoval } from "./clips/useClipRemoval";
import { DocumentFind } from "./instructions/DocumentFind";
import type { ClipCollection, InstructionEntry, InstructionDocument } from "../types";
import { InstructionTree, type RenameClip } from "./instructions/InstructionTree";
import { isClipCollectionName } from "./instructions/instructionTreeUtils";
import { ClipCollectionView } from "./clips/ClipCollectionView";
import { formatStorage } from "./clips/clipUtils";
import { InstructionUnsavedDialog } from "./InstructionUnsavedDialog";
import { ToastStack } from "./ToastStack";
import { useToasts } from "../hooks/useToasts";
import { INSTRUCTION_TOAST_MS } from "../constants";
import { useHoverSuppressionAfterResize } from "../hoverSuppression";
import { tip } from "../tooltip/tooltip";
import { capturePointer, releasePointer } from "../app/pointerCapture";

type PendingTransition = {
  run: () => void | Promise<void>;
};

// v1.8.0 T1: the key of the clip collection's running step and its result (one toast).
const CLIP_PROGRESS_KEY = "instruction-clip-progress";
const DEFAULT_SIDEBAR_WIDTH = 248;
const MIN_SIDEBAR_WIDTH = 140;
const MAX_SIDEBAR_WIDTH = 440;
const MIN_CONTENT_WIDTH = 320;
const DIVIDER_WIDTH = 7;
/** V163-M1: the width the closed list keeps (the bar with 「>」). */
const COLLAPSED_SIDEBAR_WIDTH = 28;

function usesCloseShortcut(value: string | null | undefined): boolean {
  return value?.trim().toLowerCase() === "ctrl+w";
}

function initialInstructionPath(): string | null {
  return new URLSearchParams(window.location.search).get("path");
}

function viewerOverlayOpen(selector: string) {
  return Array.from(document.querySelectorAll(selector)).some(node => !node.closest(".instructionMarkdown"));
}

function guideHelpOpen() {
  try {
    return Boolean(document.querySelector(".guideHelpPanel:popover-open"));
  } catch {
    return false;
  }
}

function pathWithin(path: string, parent: string): boolean {
  const normalize = (value: string) =>
    value.replace(/\//g, "\\").replace(/\\+$/, "").toLocaleLowerCase();
  const normalizedPath = normalize(path);
  const normalizedParent = normalize(parent);
  return normalizedPath === normalizedParent || normalizedPath.startsWith(`${normalizedParent}\\`);
}

function instructionExtensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLocaleLowerCase() : "";
}

function isMhtmlInstructionName(name: string): boolean {
  const extension = instructionExtensionOf(name);
  return extension === "mhtml" || extension === "mht";
}

async function loadMhtmlInstructionDocument(path: string): Promise<InstructionDocument> {
  const [bytes, info] = await Promise.all([readInstructionBytes(path), readInstructionInfo(path)]);
  return {
    name: info.name,
    path: info.path,
    content: "",
    assetBaseUrl: instructionAssetBaseUrl(info.path),
    size: info.size,
    modifiedAt: info.modifiedAt,
    extension: instructionExtensionOf(info.name),
    readOnly: true,
    mhtmlBytes: bytes,
  };
}

async function loadBookInstructionDocument(path: string): Promise<InstructionDocument> {
  const info = await readInstructionInfo(path);
  return {
    name: info.name,
    path: info.path,
    content: "",
    assetBaseUrl: instructionAssetBaseUrl(info.path),
    size: info.size,
    modifiedAt: info.modifiedAt,
    extension: "zip",
    readOnly: true,
  };
}

/** v1.8.0 C1: a clip collection is read from its clips.json; the folder is the asset base. */
async function loadClipCollectionDocument(path: string): Promise<InstructionDocument> {
  const collection = await readClipCollection(path);
  return {
    name: collection.name,
    path: collection.path,
    content: "",
    assetBaseUrl: instructionAssetBaseUrl(`${collection.path}\\clips.json`),
    size: 0,
    modifiedAt: collection.modifiedAt,
    extension: "clips",
    readOnly: true,
    clipCollection: collection,
  };
}

export function InstructionViewer() {
  const tauriRuntime = isTauri();
  useEffect(() => {
    installFocusModalityTracking();
  }, []);
  const instructionWindow = useMemo(
    () => (tauriRuntime ? WebviewWindow.getCurrent() : null),
    [tauriRuntime],
  );
  const renameClipRef = useRef<RenameClip>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const htmlFrameRef = useRef<HTMLIFrameElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const sidebarCloseButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarOpenButtonRef = useRef<HTMLButtonElement>(null);
  const pendingSidebarFocusRef = useRef<"open" | "close" | null>(null);
  const splitDragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(
    null,
  );
  const dirtyRef = useRef(false);
  // v1.8.0 F5: hiding is in progress (the hide itself takes the focus away).
  const hidingRef = useRef(false);
  // v1.8.0 F5: a native dialog of the viewer is open (the folder picker); its blur is not a click
  // outside.
  const nativeDialogRef = useRef(false);
  // P96-03: 一覧から → で本文へ移るとき、読み込み中で欄がまだ無ければ読み終わってから移る。
  const focusBodyAfterLoadRef = useRef(false);
  const externalCheckErrorRef = useRef<string | null>(null);
  const checkOnResumeRef = useRef(false);
  // Only the newest load may show its result: a large document that finishes late must not win.
  const mhtmlSource = useRef<ArrayBuffer | undefined>(undefined);
  const loadRequestRef = useRef(0);
  // A new document resets the clip view. A rename changes its path, not its identity.
  const [clipViewKey, setClipViewKey] = useState(0);
  const [instruction, setInstruction] = useState<InstructionDocument | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(initialInstructionPath);
  const [loading, setLoading] = useState(Boolean(initialInstructionPath()));
  const [focusLocked, setFocusLocked] = useState(readInstructionFocusLock);
  const focusLockedRef = useRef(focusLocked);
  // v1.8.0 F5: the open motion, like the dictionary's. "resting" = faded while hidden (after a hide,
  // or when the page is first drawn in the still-hidden window); the next show turns it into
  // "entering".
  const [presence, setPresence] = useState<"shown" | "resting" | "entering">(() =>
    typeof document !== "undefined" && document.visibilityState === "hidden" ? "resting" : "shown",
  );
  // Opening the ZIP is synchronous on Windows. Defer that first mount until the
  // window comes out, then keep the reader mounted across hides to retain its page.
  const [hasAppeared, setHasAppeared] = useState(presence !== "resting");
  const enterFromRest = useCallback(() => {
    setHasAppeared(true);
    setPresence((current) => (current === "resting" ? "entering" : current));
  }, []);
  // v1.8.0 G3 (利用者 2026-12-11「アプリ共通のトーストをサっと流せばいい」): the clip collection's and
  // the tree's results are the app's toasts.
  // v1.8.0 T1 (利用者 2026-12-12「手順書の枠の通知をトーストで統一」): every notice of the viewer is
  // a toast (the status line under the document and the tree's box are gone). Each goes after
  // 3 秒; a failure stays until its × is pressed; a running step (…) stays until its result
  // replaces it. Only why a document cannot be shown stays in the document's place.
  const { toasts, showToast, dismissToast, dismissToastByKey, pauseToast, runToastAction } =
    useToasts();
  const [loadError, setLoadError] = useState<string | null>(null);
  const notify = useCallback(
    (tone: "ok" | "neutral" | "error", message: string) => {
      showToast(tone, message, { durationMs: INSTRUCTION_TOAST_MS });
    },
    [showToast],
  );
  const notifyTreeError = useCallback((message: string) => notify("error", message), [notify]);
  const notifyTreeNotice = useCallback((message: string) => notify("ok", message), [notify]);
  const showClipStatus = (message: string, tone: "neutral" | "error" = "neutral") => {
    const running = tone !== "error" && message.endsWith("…");
    showToast(running ? "neutral" : tone === "error" ? "error" : "ok", message, {
      durationMs: INSTRUCTION_TOAST_MS,
      key: CLIP_PROGRESS_KEY,
      sticky: running,
    });
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  // v1.8.0 E3 (敵対的レビュー M-8): what is in the editor now, for a save that ends after more was
  // typed (that part is not thrown away by closing the editor).
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [externalDocument, setExternalDocument] = useState<InstructionDocument | null>(null);
  const [pendingTransition, setPendingTransition] = useState<PendingTransition | null>(null);
  const [pendingTransitionError, setPendingTransitionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [closeShortcutDisabled, setCloseShortcutDisabled] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readInstructionSidebarWidth(DEFAULT_SIDEBAR_WIDTH),
  );
  const [sidebarPreference, setSidebarCollapsed] = useState(readInstructionSidebarCollapsed);
  const [compactTree, setCompactTree] = useState(
    () => window.matchMedia("(max-width: 700px)").matches,
  );
  const [compactOpen, setCompactOpen] = useState(false);
  const sidebarCollapsed = compactTree ? !compactOpen : sidebarPreference;
  useEffect(() => {
    const query = window.matchMedia("(max-width: 700px)");
    const resize = () => {
      setCompactTree(query.matches);
      setCompactOpen(false);
    };
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  // V163-M1: only opening and closing spring; resizing (drag or keys) follows at once. While the
  // frame springs shut, the list stays drawn (faded and inert) until the end.
  const [sidebarToggling, setSidebarToggling] = useState(false);
  const reducedMotion = useReducedMotion() ?? false;
  // P96-03: 開いたとき・窓が前に出たときに、一覧の行へフォーカスを置く合図。
  const [treeFocusToken, setTreeFocusToken] = useState(0);
  // P97-03: MHTML is decoded in a worker before it reaches the existing HTML sanitizer.
  const [mhtmlState, setMhtmlState] = useState<{
    status: "idle" | "loading" | "ready" | "error";
    html: string | null;
    error: string | null;
    code: MhtmlErrorCode | null;
  }>({ status: "idle", html: null, error: null, code: null });
  // V160-B2: the reload button remounts the book so it opens the ZIP again.
  const [bookReloadToken, setBookReloadToken] = useState(0);
  // P97-02 F: 窓の大きさが変わった直後は、マウスが動くまで乗せた色を出さない。
  useHoverSuppressionAfterResize();
  const dirty = Boolean(editing && instruction && draft !== instruction.content);
  dirtyRef.current = dirty;

  const shortcutRevision = useRef(0);
  const refreshShortcut = useCallback(async () => {
    const request = ++shortcutRevision.current;
    try {
      const { config: { settings } } = await loadConfig();
      if (request !== shortcutRevision.current) return;
      setCloseShortcutDisabled([
        settings.focusHotkey,
        settings.launcherHotkey,
        settings.miniHotkey,
        settings.instructionHotkey,
      ].some(usesCloseShortcut));
    } catch {
      // Keep the last known binding when a config update cannot be read.
    }
  }, []);
  const loadRoots = useCallback(async () => {
    const request = ++shortcutRevision.current;
    try {
      const { roots, hotkeys } = await loadInstructionRootListing();
      if (request === shortcutRevision.current) setCloseShortcutDisabled(hotkeys.some(usesCloseShortcut));
      return roots;
    } catch (error) {
      if (request === shortcutRevision.current) void refreshShortcut();
      throw error;
    }
  }, [refreshShortcut]);
  useEffect(() => {
    if (!tauriRuntime) return;
    let disposed = false;
    const unlisten = listenForConfigChanges(() => {
      if (!disposed) void refreshShortcut();
    });
    return () => {
      disposed = true;
      void unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, [tauriRuntime, refreshShortcut]);

  const focusMainDocument = () => {
    const target =
      contentRef.current ??
      document.querySelector<HTMLElement>(".instructionContentBody .bookStage");
    target?.focus();
  };

  useEffect(() => {
    if (!instruction) document.title = "Life Launcher 手順書ビューアー";
  }, [instruction]);

  const [related, setRelated] = useState<InstructionEntry[]>([]);
  const [finding, setFinding] = useState(false);
  const [preview, setPreview] = useState(true);
  const [previewText, setPreviewText] = useState(draft);
  useEffect(() => {
    if (!editing || !preview || !instruction?.name.toLowerCase().endsWith(".md")) return;
    if (draft === instruction.content || draft.length < 4096) {
      setPreviewText(draft);
      return;
    }
    const timer = window.setTimeout(() => setPreviewText(draft), 120);
    return () => window.clearTimeout(timer);
  }, [draft, editing, instruction, preview]);
  const previewMarkup = useMemo(
    () =>
      editing && preview && instruction?.name.toLowerCase().endsWith(".md")
        ? renderSafeMarkdown(previewText)
        : null,
    [previewText, editing, instruction?.name, preview],
  );
  const [history, setHistory] = useState<{ paths: string[]; index: number }>({
    paths: [],
    index: -1,
  });
  const positions = useRef(new Map<string, number>());
  const restorePosition = useRef<number | null>(null);
  const historyFocus = useRef(false);
  const loadDocument = useCallback(
    async (path: string, openForEdit = false, backTo?: number) => {
      const body = contentRef.current;
      if (body?.dataset.path) {
        if (positions.current.size >= 80)
          positions.current.delete(positions.current.keys().next().value ?? "");
        positions.current.set(body.dataset.path, body.scrollTop);
      }
      setFinding(false);
      const request = ++loadRequestRef.current;
      setLoading(true);
      setLoadError(null);
      dismissToastByKey(CLIP_PROGRESS_KEY);
      try {
        const nextDocument = isClipCollectionName(path)
          ? await loadClipCollectionDocument(path)
          : isInstructionBookName(path)
            ? await loadBookInstructionDocument(path)
            : isMhtmlInstructionName(path)
              ? await loadMhtmlInstructionDocument(path)
              : await readInstruction(path);
        if (request !== loadRequestRef.current) return;
        historyFocus.current = backTo !== undefined;
        restorePosition.current = backTo === undefined ? 0 : (positions.current.get(path) ?? 0);
        setHistory((previous) => {
          if (backTo !== undefined) return { ...previous, index: backTo };
          if (previous.paths[previous.index] === path) return previous;
          const paths = [...previous.paths.slice(0, previous.index + 1), path].slice(-80);
          return { paths, index: paths.length - 1 };
        });
        mhtmlSource.current = nextDocument.mhtmlBytes;
        delete nextDocument.mhtmlBytes;
        if (nextDocument.clipCollection) setClipViewKey(request);
        setInstruction(nextDocument);
        setSelectedPath(nextDocument.path);
        writeLastInstructionPath(nextDocument.path);
        setDraft(nextDocument.content);
        setEditing(openForEdit && !nextDocument.readOnly);
        setExternalDocument(null);
        if (isInstructionBookName(nextDocument.name)) {
          setBookReloadToken((token) => token + 1);
        }
        if (openForEdit && nextDocument.readOnly) {
          notify("error", "この手順書は読み取り専用です");
        }
        document.title = `${nextDocument.name} - Life Launcher 手順書ビューアー`;
      } catch (error) {
        if (request !== loadRequestRef.current) return;
        mhtmlSource.current = undefined;
        setInstruction(null);
        setSelectedPath(path);
        const message = error instanceof Error ? error.message : String(error);
        setLoadError(
          isMhtmlInstructionName(path) && message.includes("20 MiB")
            ? "このMHTMLファイルは大きすぎるため表示できません（上限は20 MiBです）"
            : message,
        );
      } finally {
        if (request === loadRequestRef.current) setLoading(false);
      }
    },
    [dismissToastByKey, notify],
  );

  const requestTransition = useCallback((run: PendingTransition["run"]) => {
    if (dirtyRef.current) {
      setPendingTransition({ run });
      setPendingTransitionError(null);
      return;
    }
    void run();
  }, []);

  const requestDocument = useCallback(
    (path: string) => requestTransition(() => loadDocument(path)),
    [loadDocument, requestTransition],
  );

  useLayoutEffect(() => {
    if (loading || restorePosition.current === null) return;
    if (contentRef.current) contentRef.current.scrollTop = restorePosition.current;
    restorePosition.current = null;
    // The old document or history button can disappear while loading. Leave an
    // explicitly focused search field, dialog or tree row alone.
    if (historyFocus.current && document.activeElement === document.body) focusMainDocument();
    historyFocus.current = false;
  }, [loading, instruction]);

  const requestEditDocument = useCallback(
    (path: string) => requestTransition(() => loadDocument(path, true)),
    [loadDocument, requestTransition],
  );

  // v1.8.0 T1: from the 「保存しますか」 dialog its failure shows in the dialog; from the editor's
  // 保存 button it is a toast.
  const saveEdits = useCallback(
    async (fromDialog = false): Promise<boolean> => {
      const fail = (tone: "neutral" | "error", message: string) => {
        setPendingTransitionError(message);
        if (!fromDialog) notify(tone, message);
      };
      if (!instruction || !editing) return true;
      if (instruction.readOnly) {
        fail("error", "読み取り専用の手順書は保存できません");
        return false;
      }
      if (externalDocument) {
        fail("error", "外部変更を再読込するか、編集内容を維持するか選んでください");
        return false;
      }
      if (draft === instruction.content) {
        setEditing(false);
        return true;
      }
      setSaving(true);
      setPendingTransitionError(null);
      try {
        const result = await writeInstruction(instruction.path, draft, instruction.modifiedAt);
        setInstruction({
          ...instruction,
          content: draft,
          modifiedAt: result.modifiedAt,
          size: result.size,
        });
        if (draftRef.current !== draft) {
          fail("neutral", "保存しました。保存の間に書いた分は、まだ保存していません");
          return false;
        }
        setEditing(false);
        // A file written is not seen on the screen, so it is told.
        notify("ok", "手順書を保存しました");
        return true;
      } catch (error) {
        fail("error", error instanceof Error ? error.message : String(error));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [draft, editing, externalDocument, instruction, notify],
  );

  // v1.8.0 F5: × / Ctrl+W / the shortcut key / a click outside (unlocked) hide the viewer instead
  // of destroying it, so the document, its scroll and the tree are there at the next show.
  const hideViewer = useCallback(async () => {
    if (hidingRef.current) return;
    hidingRef.current = true;
    try {
      await releaseInstructionBooks().catch(() => undefined);
      if (instructionWindow) {
        await hideInstructionWindow(instructionWindow);
        setPresence("resting");
      } else {
        window.close();
      }
    } catch (error) {
      notify("error", String(error));
    } finally {
      hidingRef.current = false;
    }
  }, [instructionWindow, notify]);

  const toggleFocusLock = useCallback(() => {
    const next = !focusLockedRef.current;
    focusLockedRef.current = next;
    setFocusLocked(next);
    writeInstructionFocusLock(next);
  }, []);

  const chooseInstructionRootForViewer = useCallback(async () => {
    nativeDialogRef.current = true;
    try {
      return await chooseInstructionRoot();
    } finally {
      nativeDialogRef.current = false;
    }
  }, []);

  const [acceptingRequests, setAcceptingRequests] = useState(false);
  const [treeReady, setTreeReady] = useState(false);
  const onTreeReady = useCallback(() => setTreeReady(true), []);
  useEffect(() => {
    if (!tauriRuntime) return;
    let disposed = false;
    const setup = async () => {
      const unlisten = await listen<InstructionOpenRequest>(INSTRUCTION_OPEN_EVENT, (event) => {
        if (event.payload.path) requestDocument(event.payload.path);
      });
      if (disposed) {
        unlisten();
        return;
      }
      void emit(INSTRUCTION_INITIALIZING_EVENT);
      setAcceptingRequests(true);
      const path = initialInstructionPath();
      if (path) void loadDocument(path);
      return unlisten;
    };
    const unlistenPromise = setup();
    return () => {
      disposed = true;
      unlistenPromise.then((unlisten) => unlisten?.()).catch(() => undefined);
    };
  }, [loadDocument, requestDocument, tauriRuntime]);

  useEffect(() => {
    if (!instructionWindow) return;
    void instructionWindow.setAlwaysOnTop(focusLocked).catch((error) => {
      notify("error", String(error));
    });
  }, [focusLocked, instructionWindow, notify]);

  useEffect(() => {
    const content = contentRef.current;
    // v1.8.0 C2: a clip collection's fields are the app's own, not a document's check boxes.
    if (!content || !instruction || instruction.clipCollection) return;
    content.querySelectorAll("input").forEach((input) => {
      input.setAttribute("disabled", "");
      input.setAttribute("tabindex", "-1");
    });
    content.querySelectorAll("a").forEach((anchor) => {
      anchor.setAttribute("rel", "noopener noreferrer");
      anchor.removeAttribute("target");
    });
  }, [instruction, editing]);

  useEffect(() => {
    if (!instructionWindow) return;
    const unlistenPromise = instructionWindow.onCloseRequested((event) => {
      event.preventDefault();
      if (dirtyRef.current) {
        setPendingTransition({ run: hideViewer });
        setPendingTransitionError(null);
        return;
      }
      void hideViewer();
    });
    return () => {
      unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [hideViewer, instructionWindow]);

  // v1.8.0 F5: unlocked, a click outside (the viewer losing the focus) hides it. Not while there are
  // unsaved edits, a dialog of the viewer or its folder picker is open, or the viewer is minimized.
  // A viewer shown without the focus (the Next Step's start) only hides after it once had it.
  useEffect(() => {
    if (!instructionWindow) return;
    let disposed = false;
    const unlistenPromise = instructionWindow.onFocusChanged(({ payload: focused }) => {
      if (focused) {
        enterFromRest();
        return;
      }
      if (focusLockedRef.current || hidingRef.current || nativeDialogRef.current) return;
      if (dirtyRef.current) return;
      if (viewerOverlayOpen('[role="dialog"], [role="alertdialog"]')) return;
      void (async () => {
        if (await instructionWindow.isMinimized().catch(() => false)) return;
        if (!(await instructionWindow.isVisible().catch(() => false))) return;
        if (focusLockedRef.current) return;
        await hideViewer();
      })();
    });
    return () => {
      disposed = true;
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [enterFromRest, hideViewer, instructionWindow]);

  // v1.8.0 F5: a hidden viewer comes back in on the show (or, as a safety net, when the page turns
  // visible), so it can never stay blank.
  useEffect(() => {
    if (!tauriRuntime) return;
    let disposed = false;
    const unlistenPromise = listen(INSTRUCTION_SHOWN_EVENT, () => enterFromRest());
    const onVisibility = () => {
      if (document.visibilityState === "visible") enterFromRest();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [enterFromRest, tauriRuntime]);

  // Finishing the entrance animation must not cancel an in-flight read.
  const viewerResting = presence === "resting";
  useEffect(() => {
    if (viewerResting) {
      checkOnResumeRef.current = true;
      return;
    }
    if (!instruction || !selectedPath || loading) return;
    let disposed = false;
    let checking = false;
    const checkExternalChange = async () => {
      if (checking || disposed || document.hidden || hidingRef.current) return;
      checking = true;
      try {
        if (isClipCollectionName(selectedPath)) {
          const info = await readInstructionInfo(selectedPath);
          if (disposed) return;
          if (info.modifiedAt === instruction.modifiedAt) {
            externalCheckErrorRef.current = null;
            setExternalDocument(null);
            return;
          }
          const collection = await readClipCollection(selectedPath);
          if (disposed) return;
          externalCheckErrorRef.current = null;
          if (collection.modifiedAt !== instruction.modifiedAt) {
            setExternalDocument((existing) =>
              existing?.modifiedAt === collection.modifiedAt
                ? existing
                : {
                    ...instruction,
                    modifiedAt: collection.modifiedAt,
                    clipCollection: collection,
                  },
            );
          } else {
            setExternalDocument(null);
          }
          return;
        }
        if (isMhtmlInstructionName(selectedPath) || isInstructionBookName(selectedPath)) {
          const info = await readInstructionInfo(selectedPath);
          if (disposed) return;
          externalCheckErrorRef.current = null;
          if (info.modifiedAt !== instruction.modifiedAt) {
            setExternalDocument((existing) =>
              existing?.modifiedAt === info.modifiedAt
                ? existing
                : {
                    name: info.name,
                    path: info.path,
                    content: "",
                    assetBaseUrl: instruction.assetBaseUrl,
                    size: info.size,
                    modifiedAt: info.modifiedAt,
                    extension: instructionExtensionOf(info.name),
                    readOnly: true,
                  },
            );
          } else {
            setExternalDocument(null);
          }
          return;
        }
        const info = await readInstructionInfo(selectedPath);
        if (disposed) return;
        if (info.modifiedAt === instruction.modifiedAt) {
          externalCheckErrorRef.current = null;
          setExternalDocument(null);
          return;
        }
        const current = await readInstruction(selectedPath);
        if (disposed) return;
        externalCheckErrorRef.current = null;
        if (current.modifiedAt !== instruction.modifiedAt) {
          setExternalDocument((existing) =>
            existing?.modifiedAt === current.modifiedAt ? existing : current,
          );
        } else {
          setExternalDocument(null);
        }
      } catch (error) {
        const message = `外部変更を確認できません: ${error instanceof Error ? error.message : String(error)}`;
        if (!disposed && externalCheckErrorRef.current !== message) {
          externalCheckErrorRef.current = message;
          notify("error", message);
        }
      } finally {
        checking = false;
      }
    };
    let interval: number | undefined;
    const resume = () => {
      window.clearInterval(interval);
      if (document.hidden) return;
      void checkExternalChange();
      interval = window.setInterval(() => void checkExternalChange(), 2_500);
    };
    if (checkOnResumeRef.current) {
      checkOnResumeRef.current = false;
      resume();
    } else if (!document.hidden) {
      interval = window.setInterval(() => void checkExternalChange(), 2_500);
    }
    document.addEventListener("visibilitychange", resume);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [instruction, loading, notify, selectedPath, viewerResting]);

  const isMhtmlInstruction = Boolean(instruction && isMhtmlInstructionName(instruction.name));
  // Wait for committed content (including MHTML decoding), never for media or a
  // frame in a hidden WebView. Errors and an empty library are displayable too.
  const documentReady = !loading && (!isMhtmlInstruction ||
    mhtmlState.status === "ready" || mhtmlState.status === "error");
  const announced = useRef(false);
  useEffect(() => {
    if (announced.current || !acceptingRequests || !treeReady || !documentReady) return;
    announced.current = true;
    void emit(INSTRUCTION_READY_EVENT);
  }, [acceptingRequests, treeReady, documentReady]);
  const isRichDocument = Boolean(
    instruction && (instruction.name.toLocaleLowerCase().endsWith(".html") || isMhtmlInstruction),
  );
  const isBookInstruction = Boolean(instruction && isInstructionBookName(instruction.name));
  const applyCollection = useCallback((collection: ClipCollection) => {
    // Our own save: the new clips.json time is not an outside change.
    setInstruction((current) =>
      current && current.path === collection.path
        ? { ...current, modifiedAt: collection.modifiedAt, clipCollection: collection }
        : current,
    );
    // v2.0.1 R2 (敵対的レビュー M-28): a save that ends after another document
    // was opened leaves that document's "changed outside" notice alone.
    setExternalDocument((current) =>
      current && current.path !== collection.path ? current : null,
    );
  }, []);
  const {
    visible: clipCollection,
    withImport,
    remove,
    flushForPath: flushPendingClipRemovals,
    remapPath: remapPendingClipPath,
    dropPath: dropPendingClipPath,
  } = useClipRemoval(
    instruction?.clipCollection ?? null,
    toasts,
    showToast,
    dismissToast,
    applyCollection,
  );

  useEffect(() => {
    const bytes = mhtmlSource.current;
    if (!instruction || !isMhtmlInstructionName(instruction.name) || !bytes) {
      setMhtmlState({ status: "idle", html: null, error: null, code: null });
      return;
    }
    let disposed = false;
    const abort = new AbortController();
    setMhtmlState({ status: "loading", html: null, error: null, code: null });
    void renderMhtmlDocument(
      bytes,
      currentMhtmlLimits(),
      instruction.assetBaseUrl,
      abort.signal,
    )
      .then((html) => {
        if (!disposed) {
          mhtmlSource.current = undefined;
          setMhtmlState({ status: "ready", html, error: null, code: null });
        }
      })
      .catch((error) => {
        if (!disposed) {
          mhtmlSource.current = undefined;
          setMhtmlState({
            status: "error",
            html: null,
            error: error instanceof Error ? error.message : String(error),
            code: error instanceof MhtmlError ? error.code : "invalid",
          });
        }
      });
    return () => {
      disposed = true;
      abort.abort();
    };
  }, [instruction]);

  const renderedRichText = useMemo(() => {
    if (!instruction) return null;
    const name = instruction.name.toLocaleLowerCase();
    if (name.endsWith(".md")) return renderSafeMarkdown(instruction.content);
    if (name.endsWith(".html"))
      return renderSafeHtml(instruction.content, instruction.assetBaseUrl);
    if (isMhtmlInstructionName(name)) {
      return mhtmlState.status === "ready" ? mhtmlState.html : null;
    }
    return null;
  }, [instruction, mhtmlState]);

  const openExternalHref = async (href: string) => {
    try {
      const url = new URL(href);
      if (!/^https?:$/.test(url.protocol)) {
        throw new Error("http/httpsリンクだけを外部ブラウザで開けます");
      }
      const results = await executeActions([{ type: "open_url", payload: { url: url.href } }]);
      const failed = results.find((result) => !result.ok);
      if (failed) throw new Error(failed.message);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : String(error));
    }
  };

  const openExternalLink = async (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest("a");
    const href = anchor?.getAttribute("href");
    if (!href) return;
    event.preventDefault();
    if (href.startsWith("#")) {
      // Same as the HTML preview: move inside this document instead of opening it outside.
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // Keep a malformed fragment literal.
      }
      const elements = Array.from(event.currentTarget.querySelectorAll("[id], [name]"));
      const destination =
        elements.find((element) => element.id === id) ??
        elements.find((element) => element.getAttribute("name") === id);
      destination?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    await openExternalHref(href);
  };

  const prepareHtmlFrame = (frame: HTMLIFrameElement) => {
    const document = frame.contentDocument;
    if (!document) return;
    document.querySelectorAll("a").forEach((anchor) => {
      anchor.setAttribute("rel", "noopener noreferrer");
      anchor.removeAttribute("target");
    });
    document.addEventListener("click", (event) => {
      const target = event.target as { closest?: (selector: string) => Element | null } | null;
      const anchor = target?.closest?.("a");
      const href = anchor?.getAttribute("href");
      if (!href) return;
      event.preventDefault();
      if (href.startsWith("#")) {
        let id = href.slice(1);
        try {
          id = decodeURIComponent(id);
        } catch {
          // Keep a malformed fragment literal instead of navigating outside the preview.
        }
        const destination = document.getElementById(id) ?? document.getElementsByName(id)[0];
        destination?.scrollIntoView({ block: "start", behavior: "smooth" });
        return;
      }
      void openExternalHref(href);
    });
  };

  const selectedClipCollection = Boolean(selectedPath && isClipCollectionName(selectedPath));
  const externalOpenLabel = selectedClipCollection
    ? "保存した場所を開く"
    : isRichDocument
      ? "ブラウザで開く"
      : "既定のアプリで開く";

  const openInDefaultApplication = async () => {
    if (!selectedPath) return;
    try {
      if (selectedClipCollection) {
        // v1.8.0 C1: the collection's folder (clips.json, clips.md and media) opens in Explorer.
        await openInstructionFolder(selectedPath);
        return;
      }
      // v1.8.0 T1: the app opening is seen, so it is not told.
      await openInstructionInDefaultEditor(selectedPath);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : String(error));
    }
  };

  const startEditing = () => {
    if (!instruction || editing) return;
    setFinding(false);
    if (instruction.readOnly) {
      notify("error", "この手順書は読み取り専用です");
      return;
    }
    setDraft(instruction.content);
    setEditing(true);
  };

  const discardEdits = () => {
    setDraft(instruction?.content ?? "");
    // v1.8.0 T1: the editor closing is seen, so it is not told.
    setEditing(false);
  };

  const reloadExternalDocument = () => {
    if (!externalDocument) return;
    if (
      isMhtmlInstructionName(externalDocument.name) ||
      isInstructionBookName(externalDocument.name) ||
      isClipCollectionName(externalDocument.name)
    ) {
      setExternalDocument(null);
      void loadDocument(externalDocument.path);
      return;
    }
    setInstruction(externalDocument);
    setDraft(externalDocument.content);
    // v1.8.0 T1: the new text is seen, so it is not told.
    setExternalDocument(null);
  };

  const keepEditsOverExternalDocument = () => {
    if (!externalDocument) return;
    setInstruction(externalDocument);
    setExternalDocument(null);
    notify("neutral", "編集内容を維持します。保存時に外部版を上書きします");
  };

  const runPendingTransition = async (saveFirst: boolean) => {
    const pending = pendingTransition;
    if (!pending) return;
    if (saveFirst && !(await saveEdits(true))) return;
    if (!saveFirst) {
      setDraft(instruction?.content ?? "");
      setEditing(false);
    }
    setPendingTransition(null);
    setPendingTransitionError(null);
    await pending.run();
  };

  const handlePathChanged = (oldPath: string, newPath: string) => {
    remapPendingClipPath(oldPath, newPath);
    setHistory((prev) => ({
      ...prev,
      paths: prev.paths.map((p) =>
        pathWithin(p, oldPath) ? newPath + p.slice(oldPath.length) : p,
      ),
    }));
    if (!selectedPath || !pathWithin(selectedPath, oldPath)) return;
    const nextPath = `${newPath}${selectedPath.slice(oldPath.length)}`;
    if (instruction?.clipCollection && !loading) {
      const name = nextPath.split(/[\\/]/).pop() ?? instruction.name;
      const remap = (doc: InstructionDocument | null) =>
        doc?.clipCollection && doc.path === selectedPath
          ? {
              ...doc,
              path: nextPath,
              name,
              assetBaseUrl: instructionAssetBaseUrl(`${nextPath}\\clips.json`),
              clipCollection: { ...doc.clipCollection, path: nextPath, name },
            }
          : doc;
      setInstruction(remap);
      setExternalDocument(remap);
      setSelectedPath(nextPath);
      writeLastInstructionPath(nextPath);
      document.title = `${name} - Life Launcher 手順書ビューアー`;
      return;
    }
    if (instruction && editing) {
      const nextName = nextPath.split(/[\\/]/).pop() ?? instruction.name;
      setInstruction({ ...instruction, name: nextName, path: nextPath });
      setSelectedPath(nextPath);
      setExternalDocument((current) =>
        current ? { ...current, name: nextName, path: nextPath } : null,
      );
      document.title = `${nextName} - Life Launcher 手順書ビューアー`;
      return;
    }
    void loadDocument(nextPath);
  };

  const handlePathRemoved = (path: string) => {
    dropPendingClipPath(path);
    setHistory((prev) => ({
      index: prev.paths.slice(0, prev.index + 1).filter((p) => !pathWithin(p, path)).length - 1,
      paths: prev.paths.filter((p) => !pathWithin(p, path)),
    }));
    if (!selectedPath || !pathWithin(selectedPath, path)) return;
    setInstruction(null);
    setSelectedPath(null);
    setDraft("");
    setEditing(false);
    setExternalDocument(null);
    // v1.8.0 T1: the document going away (its file or folder was removed in the tree) is seen.
    document.title = "Life Launcher 手順書ビューアー";
  };

  const sidebarBounds = useCallback(() => {
    const workspaceWidth = workspaceRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    const maxWidth = Math.max(
      MIN_SIDEBAR_WIDTH,
      Math.min(
        MAX_SIDEBAR_WIDTH,
        workspaceWidth * 0.45,
        workspaceWidth - MIN_CONTENT_WIDTH - DIVIDER_WIDTH,
      ),
    );
    return { min: MIN_SIDEBAR_WIDTH, max: maxWidth };
  }, []);

  const clampSidebarWidth = useCallback(
    (width: number) => {
      const bounds = sidebarBounds();
      return Math.round(Math.min(Math.max(width, bounds.min), bounds.max));
    },
    [sidebarBounds],
  );

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    capturePointer(event.currentTarget, event.pointerId);
    splitDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: sidebarWidth,
    };
    setResizingSidebar(true);
    event.preventDefault();
  };

  const moveSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = splitDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setSidebarWidth(clampSidebarWidth(drag.startWidth + event.clientX - drag.startX));
  };

  const stopSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (splitDragRef.current?.pointerId !== event.pointerId) return;
    splitDragRef.current = null;
    setResizingSidebar(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      releasePointer(event.currentTarget, event.pointerId);
    }
  };

  useEffect(() => {
    writeInstructionSidebarWidth(sidebarWidth);
  }, [sidebarWidth]);

  useLayoutEffect(() => {
    const target = pendingSidebarFocusRef.current;
    if (!target) return;
    pendingSidebarFocusRef.current = null;
    if (target === "open" && sidebarCollapsed) {
      sidebarOpenButtonRef.current?.focus({ preventScroll: true });
    } else if (target === "close" && !sidebarCollapsed) {
      sidebarCloseButtonRef.current?.focus({ preventScroll: true });
    }
  }, [sidebarCollapsed]);

  const toggleSidebar = useCallback(
    (collapsed: boolean, moveFocus = true) => {
      if (moveFocus) {
        pendingSidebarFocusRef.current = collapsed ? "open" : "close";
      }
      setSidebarToggling(true);
      if (compactTree) setCompactOpen(!collapsed);
      else {
        setSidebarCollapsed(collapsed);
        writeInstructionSidebarCollapsed(collapsed);
      }
    },
    [compactTree],
  );

  // P96-03: 開いた直後と、窓が前に出たときに、どこにもフォーカスが無ければ一覧へ置く。
  // P97-02 A: 初めて開いたときは、一覧の読み込みと窓が前に出る順番の都合で
  // 置いたフォーカスが効かないことがあるため、少し遅らせてもう一度確かめる。
  useEffect(() => {
    let focusTimer: number | null = null;
    const placeTreeFocus = () => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      setTreeFocusToken((current) => current + 1);
      // 窓が前に出る前に置くと効かないことがあるので、フレームを跨いで確かめ直す。
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        if (document.activeElement === document.body) {
          const row =
            document.querySelector<HTMLElement>('.instructionTreeRow[aria-selected="true"]') ??
            document.querySelector<HTMLElement>('.instructionTreeRow[tabindex="0"]') ??
            document.querySelector<HTMLElement>(".instructionTreeRow") ??
            document.querySelector<HTMLElement>(".guideShortcut[aria-current=page]") ??
            document.querySelector<HTMLElement>(".libraryToggle");
          if (row && !row.closest("[hidden]")) {
            row.focus();
          } else {
            sidebarOpenButtonRef.current?.focus({ preventScroll: true });
          }
        }
      }, 180);
    };
    placeTreeFocus();
    window.addEventListener("focus", placeTreeFocus);
    // 窓が表示されたとき（非表示で作ってから出す）にもう一度確かめる。
    document.addEventListener("visibilitychange", placeTreeFocus);
    return () => {
      window.removeEventListener("focus", placeTreeFocus);
      document.removeEventListener("visibilitychange", placeTreeFocus);
      if (focusTimer !== null) window.clearTimeout(focusTimer);
    };
  }, []);

  /** 一覧の、開いているファイルの行(なければ先頭の行)へフォーカスを戻す。 */
  const focusTreeRow = () => {
    if (sidebarCollapsed) {
      sidebarOpenButtonRef.current?.focus({ preventScroll: true });
      return;
    }
    const row =
      document.querySelector<HTMLElement>('.instructionTreeRow[aria-selected="true"]') ??
      document.querySelector<HTMLElement>('.instructionTreeRow[tabindex="0"]') ??
      document.querySelector<HTMLElement>(".instructionTreeRow") ??
      document.querySelector<HTMLElement>(".guideShortcut[aria-current=page]") ??
      document.querySelector<HTMLElement>(".libraryToggle");
    row?.focus();
  };

  /**
   * 一覧から → で本文の欄へ移る。その場でファイルを開く場合は、読み込み中に欄が
   * 作り直されてフォーカスが外れるため、読み終わってから移す。
   */
  const focusDocumentBody = (opening: boolean) => {
    if (opening) {
      focusBodyAfterLoadRef.current = true;
      return;
    }
    focusMainDocument();
  };

  useEffect(() => {
    if (!focusBodyAfterLoadRef.current || loading) return;
    focusBodyAfterLoadRef.current = false;
    focusMainDocument();
  }, [instruction, loading]);

  /**
   * P96-03: 本文の欄の十字キー。↑↓ 40px、PageUp/PageDown 1画面、Home/End 先頭と最後、
   * ← で一覧へ戻る。HTML の手順書は iframe の中の文書をスクロールする。
   */
  const handleDocumentKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    // v1.8.0 C2: inside a clip collection the keys belong to the card or field that has them.
    if (clipCollection && event.target !== event.currentTarget) return;
    const htmlWindow = isRichDocument ? htmlFrameRef.current?.contentWindow : null;
    const content = contentRef.current;
    if (!htmlWindow && !content) return;
    const current = () => (htmlWindow ? htmlWindow.scrollY : (content?.scrollTop ?? 0));
    const max = () =>
      htmlWindow
        ? Math.max(
            0,
            (htmlWindow.document.scrollingElement ?? htmlWindow.document.documentElement)
              .scrollHeight - htmlWindow.innerHeight,
          )
        : Math.max(0, (content?.scrollHeight ?? 0) - (content?.clientHeight ?? 0));
    const viewport = () => (htmlWindow ? htmlWindow.innerHeight : (content?.clientHeight ?? 0));
    const scrollTo = (top: number) => {
      const next = Math.max(0, Math.min(top, max()));
      if (htmlWindow) htmlWindow.scrollTo(0, next);
      else if (content) content.scrollTop = next;
    };
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        focusTreeRow();
        return;
      case "ArrowDown":
        event.preventDefault();
        scrollTo(current() + 40);
        return;
      case "ArrowUp":
        event.preventDefault();
        scrollTo(current() - 40);
        return;
      case "PageDown":
        event.preventDefault();
        scrollTo(current() + Math.round(viewport() * 0.9));
        return;
      case "PageUp":
        event.preventDefault();
        scrollTo(current() - Math.round(viewport() * 0.9));
        return;
      case "Home":
        event.preventDefault();
        scrollTo(0);
        return;
      case "End":
        event.preventDefault();
        scrollTo(max());
        return;
      default:
        return;
    }
  };

  /** P96-03: ヘッダーのボタンの間を ←→ で移る(端では止まる)。 */
  const moveHeaderFocus = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const header = headerRef.current;
    if (!header) return;
    const buttons = Array.from(header.querySelectorAll<HTMLElement>("button:not([disabled])"));
    const active = document.activeElement as HTMLElement | null;
    const index = active ? buttons.indexOf(active) : -1;
    if (index < 0) return;
    event.preventDefault();
    buttons[index + (event.key === "ArrowRight" ? 1 : -1)]?.focus();
  };

  const resizeSidebarFromKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const bounds = sidebarBounds();
    if (event.key === "Home") setSidebarWidth(bounds.min);
    else if (event.key === "End") setSidebarWidth(bounds.max);
    else
      setSidebarWidth((current) =>
        clampSidebarWidth(current + (event.key === "ArrowRight" ? 16 : -16)),
      );
  };

  const cycleViewerSize = async () => {
    const documentScroll = contentRef.current?.scrollTop ?? 0;
    const editorScroll = editorRef.current?.scrollTop ?? 0;
    if (!sidebarCollapsed) {
      setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    }
    try {
      if (instructionWindow) await cycleInstructionWindowSize(instructionWindow);
    } catch (error) {
      notify("error", String(error));
    } finally {
      window.requestAnimationFrame(() => {
        if (contentRef.current) contentRef.current.scrollTop = documentScroll;
        if (editorRef.current) editorRef.current.scrollTop = editorScroll;
      });
    }
  };

  const canFind =
    instruction && !loading && !editing && !clipCollection && !isBookInstruction && !isRichDocument;
  const navigate = (delta: number) => {
    const index = history.index + delta;
    const path = history.paths[index];
    if (path && !loading) requestTransition(() => loadDocument(path, false, index));
  };
  function formatDraft(prefix: string, suffix = "") {
    const input = editorRef.current;
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const text = draft.slice(start, end) || "テキスト";
    const leading = !suffix && start && draft[start - 1] !== "\n" ? "\n" : "";
    const value = leading + prefix + text + suffix;
    input.focus();
    if (!document.execCommand("insertText", false, value)) {
      setDraft(draft.slice(0, start) + value + draft.slice(end));
    }
    const pos = start + leading.length + prefix.length;
    requestAnimationFrame(() => input.setSelectionRange(pos, pos + text.length));
  }
  const visibleSidebarWidth = clampSidebarWidth(sidebarWidth);
  const workspaceStyle = {
    "--instruction-sidebar-width": `${visibleSidebarWidth}px`,
  } as CSSProperties;

  return (
    <main
      onKeyDownCapture={(event) => {
        // History takes precedence over the tree, book and header's plain arrow keys.
        if (
          !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
          !["ArrowLeft", "ArrowRight"].includes(event.key) ||
          event.defaultPrevented || event.nativeEvent.isComposing || editing ||
          (event.target as HTMLElement).closest("input, textarea, select, [contenteditable]") ||
          viewerOverlayOpen('[aria-modal="true"], [role="menu"]') ||
          guideHelpOpen()
        ) return;
        event.preventDefault();
        event.stopPropagation();
        navigate(event.key === "ArrowLeft" ? -1 : 1);
      }}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          viewerOverlayOpen('[aria-modal="true"]') ||
          guideHelpOpen()
        )
          return;
        if (event.ctrlKey && event.key.toLowerCase() === "s" && editing) {
          event.preventDefault();
          if (!saving && dirty && !externalDocument) void saveEdits();
        } else if (
          event.ctrlKey &&
          event.key.toLowerCase() === "e" &&
          instruction &&
          !instruction.readOnly &&
          !editing &&
          !loading
        ) {
          event.preventDefault();
          startEditing();
        } else if (event.ctrlKey && event.key.toLowerCase() === "f" && canFind) {
          event.preventDefault();
          setFinding(true);
          document.querySelector<HTMLInputElement>(".guideFind input")?.select();
        } else if (
          event.key === "/" &&
          !event.ctrlKey &&
          !event.altKey &&
          !(event.target as HTMLElement).closest("input, textarea, select, [contenteditable]")
        ) {
          event.preventDefault();
          if (sidebarCollapsed) toggleSidebar(false, false);
          requestAnimationFrame(() =>
            document.querySelector<HTMLInputElement>(".instructionSearchField input")?.focus(),
          );
        }
      }}
      className={`instructionShell${resizingSidebar ? " instructionShell--resizing" : ""}`}
      data-presence={presence}
      onAnimationEnd={(event) => {
        if (
          event.target === event.currentTarget &&
          event.animationName === "instruction-window-enter"
        ) {
          setPresence("shown");
        }
      }}
    >
      <header
        className="instructionHeader"
        data-tauri-drag-region=""
        onKeyDown={moveHeaderFocus}
        ref={headerRef}
      >
        <div className="guideBrand" data-tauri-drag-region="">
          <UiIcon name="book" size={20} />
          手順書
        </div>
        <div className="guideHistory">
          <button
            type="button"
            aria-label="前の手順書"
            disabled={loading || history.index < 1}
            onClick={() => navigate(-1)}
            {...tip("戻る")}
          >
            <UiIcon name="chevronLeft" size={16} />
          </button>
          <button
            type="button"
            aria-label="次の手順書"
            disabled={loading || history.index + 1 >= history.paths.length}
            onClick={() => navigate(1)}
            {...tip("進む")}
          >
            <UiIcon name="chevronRight" size={16} />
          </button>
        </div>
        <div className="instructionHeaderTitle" data-tauri-drag-region="">
          <span className="instructionHeaderEyebrow" data-tauri-drag-region="">
            {clipCollection
              ? `クリップ集 · ${clipCollection.items.length} 件 · ${formatStorage(clipCollection.mediaBytes)}`
              : (selectedPath?.split(/[\\/]/).reverse()[1] ?? "手順書")}
          </span>
          <strong data-tauri-drag-region="" {...tip(instruction?.name, { overflow: true })}>
            {instruction?.name ?? "手順書ビューアー"}
          </strong>
        </div>
        <div className="instructionHeaderActions">
          {instruction && !instruction.readOnly ? (
            <button
              aria-label="手順書を編集"
              aria-pressed={editing}
              className="instructionIconButton"
              disabled={loading || editing}
              onClick={startEditing}
              {...tip("編集")}
              type="button"
            >
              <UiIcon name="edit" size={16} />
              <span>編集</span>
            </button>
          ) : null}
          {canFind && (
            <button
              className="instructionIconButton"
              type="button"
              aria-label="本文を検索"
              aria-pressed={finding}
              {...tip("本文を検索 (Ctrl+F)")}
              onClick={() => setFinding(!finding)}
            >
              <UiIcon name="search" size={16} />
            </button>
          )}
          {selectedPath ? (
            <button
              aria-label="手順書を再読み込み"
              className="instructionIconButton"
              disabled={loading}
              onClick={() => requestTransition(() => loadDocument(selectedPath))}
              {...tip("再読み込み")}
              type="button"
            >
              <UiIcon name="refresh" size={18} />
            </button>
          ) : null}
          {selectedPath ? (
            <button
              aria-label={externalOpenLabel}
              className="instructionIconButton"
              onClick={() => void openInDefaultApplication()}
              {...tip(externalOpenLabel)}
              type="button"
            >
              <UiIcon name="external" size={18} />
            </button>
          ) : null}
          <WindowLockButton
            className="instructionIconButton instructionLockButton"
            locked={focusLocked}
            onToggle={toggleFocusLock}
            size={18}
          />
          <button
            aria-label="ビューアーのサイズを切り替える"
            className="instructionIconButton"
            onClick={() => void cycleViewerSize()}
            {...tip("ビューアーのサイズを切り替える")}
            type="button"
          >
            <UiIcon name="maximize" size={18} />
          </button>
        </div>
        <WindowControls variant="instruction" closeShortcutDisabled={closeShortcutDisabled} />
      </header>

      <div
        className={`instructionWorkspace${sidebarCollapsed ? " instructionWorkspace--collapsed" : ""}`}
        ref={workspaceRef}
        style={workspaceStyle}
      >
        <motion.div
          animate={{
            width: sidebarCollapsed
              ? COLLAPSED_SIDEBAR_WIDTH
              : visibleSidebarWidth + DIVIDER_WIDTH,
          }}
          className="instructionSidebarFrame"
          initial={false}
          onAnimationComplete={() => setSidebarToggling(false)}
          transition={
            sidebarToggling && !resizingSidebar && !reducedMotion ? springCollapse : { duration: 0 }
          }
        >
          {sidebarCollapsed ? (
            <div className="instructionSidebarCollapsedBar" style={{ width: COLLAPSED_SIDEBAR_WIDTH }}>
              <button
                aria-controls="instruction-sidebar"
                aria-expanded={false}
                aria-label="手順書一覧を開く"
                className="instructionSidebarToggle"
                onClick={() => toggleSidebar(false)}
                ref={sidebarOpenButtonRef}
                {...tip("手順書一覧を開く")}
                type="button"
              >
                <UiIcon name="chevronRight" size={16} />
              </button>
            </div>
          ) : null}

          <motion.aside
            animate={sidebarCollapsed ? { opacity: 0, x: -8 } : { opacity: 1, x: 0 }}
            aria-hidden={sidebarCollapsed || undefined}
            aria-label="手順書一覧"
            className="instructionSidebar"
            hidden={sidebarCollapsed && !(sidebarToggling && !reducedMotion)}
            id="instruction-sidebar"
            initial={false}
            {...(sidebarCollapsed ? { inert: "" } : {})}
            transition={reducedMotion ? { duration: 0 } : springCollapse}
          >
            <div className="instructionSidebarHeading">
              <span>ライブラリ</span>
              <button
                type="button"
                aria-label="手順書の操作ガイド"
                className="guideHelp"
                {...tip("操作ガイド")}
                onClick={(event) =>
                  (event.currentTarget.nextElementSibling as HTMLElement)?.togglePopover()
                }
              >
                <UiIcon name="help" size={16} />
              </button>
              <section
                ref={(node) => {
                  if (node && !node.popover) node.popover = "auto";
                }}
                className="guideHelpPanel"
                aria-label="手順書の操作ガイド"
              >
                <strong>手順書の操作ガイド</strong>
                <p>
                  フォルダ横の ＋
                  で手順書を作成できます。名前の変更や一手への紐づけは、ファイルを右クリックしてください。
                </p>
                <p>クリップ集ではリンクを貼り付けて取り込み、ハートでお気に入りに追加できます。</p>
                {[
                  ["一覧を検索", "/"],
                  ["本文を検索（Markdown・テキスト）", "Ctrl + F"],
                  ["編集 ／ 保存", "Ctrl + E ／ S"],
                  ["戻る ／ 進む", "Alt + ← ／ →"],
                  ["クリップを移動（自分の並び）", "Alt + ↑ ／ ↓"],
                  ["削除を取り消す", "Ctrl + Z"],
                ].map(([label, key]) => (
                  <div key={label}>
                    {label}
                    <kbd>{key}</kbd>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={(event) => event.currentTarget.parentElement?.hidePopover()}
                >
                  閉じる
                </button>
              </section>
              <button
                aria-controls="instruction-sidebar"
                aria-expanded={!sidebarCollapsed}
                aria-label="手順書一覧を閉じる"
                className="instructionSidebarToggle"
                onClick={() => toggleSidebar(true)}
                ref={sidebarCloseButtonRef}
                {...tip("手順書一覧を閉じる")}
                type="button"
              >
                <UiIcon name="chevronLeft" size={16} />
              </button>
            </div>
            <InstructionTree
              loadRoots={loadRoots}
              onTreeReady={onTreeReady}
              renameClipRef={renameClipRef}
              onRelated={setRelated}
              onReadFailure={(message, retry) =>
                showToast("error", message, {
                  retry: true,
                  actionLabel: "再試行",
                  onAction: async () => {
                    await retry();
                    return true;
                  },
                })
              }
              focusToken={treeFocusToken}
              onChooseInstructionRoot={chooseInstructionRootForViewer}
              onEditFile={requestEditDocument}
              onEnterDocument={focusDocumentBody}
              onError={notifyTreeError}
              onNotice={notifyTreeNotice}
              onPathChanged={handlePathChanged}
              onPathRemoved={handlePathRemoved}
              onSelectFile={requestDocument}
              selectedPath={selectedPath}
            />
          </motion.aside>

          <div
            aria-label="手順書一覧の幅を調整"
            aria-orientation="vertical"
            aria-valuemax={Math.round(sidebarBounds().max)}
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuenow={visibleSidebarWidth}
            className="instructionSidebarDivider"
            hidden={sidebarCollapsed}
            onDoubleClick={() => toggleSidebar(true, false)}
            onKeyDown={resizeSidebarFromKeyboard}
            onPointerCancel={stopSidebarResize}
            onPointerDown={startSidebarResize}
            onPointerMove={moveSidebarResize}
            onPointerUp={stopSidebarResize}
            role="separator"
            tabIndex={0}
            {...tip("ドラッグして一覧の幅を調整")}
          />
        </motion.div>

        <section
          aria-busy={loading || (isMhtmlInstruction && mhtmlState.status === "loading")}
          aria-label="手順書本文"
          className="instructionContentPane"
        >
          {externalDocument ? (
            <div className="instructionExternalBanner" role="status">
              <strong>{editing ? "外部で変更されています" : "外部で更新されています"}</strong>
              <span>
                {editing
                  ? "現在の編集内容を保存すると外部版を上書きします。"
                  : "表示中の内容より新しい版があります。"}
              </span>
              <div>
                <button onClick={reloadExternalDocument} type="button">
                  {editing ? "外部版を再読込" : "再読み込み"}
                </button>
                {editing ? (
                  <button onClick={keepEditsOverExternalDocument} type="button">
                    編集内容を維持
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {finding && canFind && (
            <DocumentFind
              content={contentRef}
              revision={`${instruction.path}:${instruction.modifiedAt}`}
              close={() => {
                setFinding(false);
                focusMainDocument();
              }}
            />
          )}
          <div className="instructionContentBody">
            {loading ? (
              <div className="instructionEmptyState" role="status">
                読み込んでいます
              </div>
            ) : loadError && !instruction ? (
              <div className="instructionEmptyState instructionEmptyState--error" role="alert">
                <strong>手順書を表示できません</strong>
                <span>{loadError}</span>
                {selectedPath && (
                  <button type="button" onClick={() => requestDocument(selectedPath)}>
                    再試行
                  </button>
                )}
              </div>
            ) : instruction && editing ? (
              <div className="instructionEditor" data-preview={preview}>
                <div className="instructionEditorToolbar">
                  {instruction.name.toLowerCase().endsWith(".md") && (
                    <div className="guideFormatting">
                      {(
                        [
                          ["太字", "B", "**", "**"],
                          ["見出し", "H2", "## ", ""],
                          ["チェックリスト", "☑", "- [ ] ", ""],
                          ["引用", "❞", "> ", ""],
                        ] as const
                      ).map(([label, icon, prefix, suffix]) => (
                        <button
                          key={label}
                          type="button"
                          aria-label={label}
                          {...tip(label)}
                          onClick={() => formatDraft(prefix, suffix)}
                        >
                          {prefix === "- [ ] " ? <UiIcon name="check" size={16} /> : icon}
                        </button>
                      ))}
                    </div>
                  )}
                  <span>{dirty ? "未保存の変更" : "編集中"}</span>
                  <div>
                    <button
                      type="button"
                      aria-pressed={preview}
                      onClick={() => setPreview(!preview)}
                    >
                      プレビュー
                    </button>
                    <button disabled={saving} onClick={discardEdits} type="button">
                      破棄
                    </button>
                    <button
                      disabled={saving || !dirty || Boolean(externalDocument)}
                      onClick={() => void saveEdits()}
                      type="button"
                    >
                      {saving ? "保存中…" : "保存"}
                    </button>
                  </div>
                </div>
                <textarea
                  autoComplete="off"
                  aria-label={`${instruction.name}を編集`}
                  className="instructionEditorTextarea app-scrollbar"
                  onChange={(event) => setDraft(event.target.value)}
                  onScroll={(event) => {
                    const input = event.currentTarget;
                    const pane = input.nextElementSibling;
                    if (pane)
                      pane.scrollTop =
                        (input.scrollTop / Math.max(1, input.scrollHeight - input.clientHeight)) *
                        (pane.scrollHeight - pane.clientHeight);
                  }}
                  ref={editorRef}
                  spellCheck={false}
                  value={draft}
                />
                {preview && (
                  <div className="guidePreview app-scrollbar">
                    {previewMarkup !== null ? (
                      <div
                        ref={(node) => {
                          if (node) node.inert = true;
                        }}
                        className="instructionMarkdown"
                        dangerouslySetInnerHTML={{ __html: previewMarkup }}
                      />
                    ) : (
                      <pre className="instructionPlainText">{draft}</pre>
                    )}
                  </div>
                )}
              </div>
            ) : instruction && isBookInstruction ? (
              hasAppeared && (
                <InstructionBook
                  key={`${instruction.path}#${bookReloadToken}`}
                  name={instruction.name}
                  path={instruction.path}
                />
              )
            ) : instruction ? (
              <>
                <div
                  aria-label="手順書本文"
                  className={`instructionDocument app-scrollbar${isRichDocument ? " instructionDocument--html" : ""}${clipCollection ? " instructionDocument--clips" : ""}`}
                  onClick={(event) => void openExternalLink(event)}
                  onKeyDown={handleDocumentKeyDown}
                  data-path={instruction.path}
                  ref={contentRef}
                  tabIndex={0}
                >
                  {clipCollection ? (
                    <ClipCollectionView
                      // v1.8.0 E1 (H-16): another collection starts fresh (no dialog, bulk or
                      // queue of the one before).
                      key={clipViewKey}
                      collection={clipCollection}
                      onRename={async (name) => {
                        if (!renameClipRef.current) throw new Error("一覧を読み込み中です");
                        await renameClipRef.current(
                          clipCollection.path,
                          clipCollection.name.replace(/\.clips$/i, ""),
                          name,
                        );
                      }}
                      withImport={withImport}
                      onCollectionChange={applyCollection}
                      onFlushPendingRemovals={() => flushPendingClipRemovals(clipCollection.path)}
                      onRemove={remove}
                      onNativeDialog={(open) => {
                        nativeDialogRef.current = open;
                      }}
                      onOpenUrl={(url) => void openExternalHref(url)}
                      onStatus={showClipStatus}
                      reducedMotion={reducedMotion}
                    />
                  ) : isMhtmlInstruction && mhtmlState.status === "error" ? (
                    <div
                      className="instructionEmptyState instructionEmptyState--error"
                      role="alert"
                    >
                      <strong>
                        {mhtmlState.code === "too-large"
                          ? "このMHTMLファイルは大きすぎるため表示できません"
                          : "このMHTMLファイルは表示できません"}
                      </strong>
                      <span>{mhtmlState.error}</span>
                    </div>
                  ) : isMhtmlInstruction && mhtmlState.status === "loading" ? (
                    <div className="instructionEmptyState" role="status">
                      MHTMLを読み込んでいます
                    </div>
                  ) : isRichDocument && renderedRichText !== null ? (
                    <iframe
                      className="instructionHtmlFrame"
                      onLoad={(event) => prepareHtmlFrame(event.currentTarget)}
                      ref={htmlFrameRef}
                      sandbox="allow-same-origin"
                      srcDoc={renderedRichText}
                      title={`${instruction.name}のプレビュー`}
                    />
                  ) : renderedRichText !== null ? (
                    <article
                      className="instructionMarkdown"
                      dangerouslySetInnerHTML={{ __html: renderedRichText }}
                    />
                  ) : (
                    <pre className="instructionPlainText">{instruction.content}</pre>
                  )}
                </div>
                {!clipCollection && !isRichDocument && renderedRichText !== null && (
                  <InstructionOutline
                    related={related}
                    onSelect={requestDocument}
                    key={instruction.path}
                    content={contentRef}
                    markup={renderedRichText}
                  />
                )}
              </>
            ) : (
              <div className="instructionEmptyState">
                <EmptyHint
                  icon="book"
                  heading="手順書を選ぶと、ここに表示されます"
                  detail={visibleSidebarWidth < 204
                    ? "検索欄の下の「読み込む」からフォルダを追加できます。"
                    : "検索欄の下の「フォルダを読み込む」から追加できます。"}
                />
              </div>
            )}
          </div>
        </section>
      </div>

      <InstructionUnsavedDialog
        error={pendingTransitionError}
        onContinueEditing={() => {
          setPendingTransition(null);
          setPendingTransitionError(null);
        }}
        onDiscard={() => void runPendingTransition(false)}
        onSave={() => void runPendingTransition(true)}
        open={Boolean(pendingTransition)}
        saving={saving}
      />

      <ToastStack
        instruction
        onAction={(id) => void runToastAction(id)}
        onDismiss={dismissToast}
        onPause={pauseToast}
        toasts={toasts}
      />
    </main>
  );
}
