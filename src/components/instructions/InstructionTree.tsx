import type { CSSProperties, KeyboardEvent } from "react";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { springCollapse, staggerMax, staggerStep } from "../../motion";
import {
  createClipCollection,
  createInstructionFile,
  createInstructionFolder,
  loadConfig,
  openInstructionFolder,
  openInstructionInDefaultEditor,
  renameInstructionFile,
  renameInstructionFolder,
  revealInstructionInExplorer,
  searchInstructionFiles,
  saveConfigAndNotifyDashboard,
  updateInstructionReferences,
} from "../../tauri";
import type { InstructionEntry, InstructionRoot } from "../../types";
import { INSTRUCTION_FOLDER_LIMIT } from "../../types";
import { resolveProjectColorId } from "../../projectIdentity";
import { SOURCE_LOCK_REASON, sourceLockedByUnfinishedToday } from "../../sourceEdit";
import { ContextMenu } from "../ContextMenu";
import { ConfirmDialog } from "../ConfirmDialog";
import { useLibraryDrag } from "./useLibraryDrag";
import { InstructionLibrary } from "./InstructionLibrary";
import {
  libraryKey,
  readLibrary,
  remapLibrary,
  type SectionId,
  type Library,
} from "./libraryPreferences";
import { ProjectIcon } from "../ProjectIcon";
import { PROJECT_ICON_IDS, type ProjectIconId } from "../../types";
import { PROJECT_ICON_LABELS } from "../../projectIdentity";

export type RenameClip = (path: string, initialName: string, name: string) => Promise<void>;
import {
  BOOKMARKLET_COPIED,
  BOOKMARKLET_HELP,
  BOOKMARKLET_TITLE,
  repliesBookmarkletUrl,
} from "../clips/repliesBookmarklet";
import {
  X_ARTICLE_BOOKMARKLET_HELP,
  X_ARTICLE_BOOKMARKLET_TITLE,
  xArticleBookmarkletUrl,
} from "../clips/xArticleBookmarklet";
import { UiIcon, type UiIconName } from "../UiIcon";
import { tip } from "../../tooltip/tooltip";
import {
  ROOT_ORDER_KEY,
  pathKey,
  isWithinPath,
  matchingRoot,
  resultBreadcrumb,
  fileStem,
  instructionFileIcon,
  instructionFileTone,
  isClipCollectionName,
  isHtmlLikeInstruction,
  instructionExtension,
  orderEntries,
  isEditableInstruction,
  replacePathPrefix,
  rewriteProjectReferences,
  type VisibleTreeNode,
  type ContextTarget,
  type ContextMenuState,
  type OperationDialogState,
  type ConfirmState,
  type ProjectLinkDialogState,
} from "./instructionTreeUtils";
import { useInstructionTreeState } from "./useInstructionTreeState";
import { InstructionTreeRow } from "./InstructionTreeRow";
import { InstructionTreeDialogs } from "./InstructionTreeDialogs";

type InstructionTreeProps = {
  loadRoots: () => Promise<InstructionRoot[]>;
  onTreeReady: () => void;
  renameClipRef: React.Ref<RenameClip>;
  selectedPath: string | null;
  onRelated: (entries: InstructionEntry[]) => void;
  onReadFailure: (message: string, retry: () => Promise<void>) => void;
  onChooseInstructionRoot: () => Promise<InstructionRoot | null>;
  onSelectFile: (path: string) => void;
  onEditFile: (path: string) => void;
  onPathChanged: (oldPath: string, newPath: string) => void;
  onPathRemoved: (path: string) => void;
  // P96-03: ビューアーを開いたとき・窓が前に出たときに、一覧の行へフォーカスを置く合図。
  focusToken?: number;
  // P96-03: ファイルの行で → を押したとき、本文の欄へ移る(開く場合は true)。
  onEnterDocument?: (opening: boolean) => void;
  /** v1.8.0 G3: a notice of something not seen on the screen, shown as the app's toast. */
  onNotice: (message: string) => void;
  /** v1.8.0 T1 (利用者 2026-12-12「手順書の知らせをトーストで統一」): a failure, shown as the app's
      toast (it stays until its × is pressed). The tree's own status box is gone. */
  onError: (message: string) => void;
};

/** v1.8.0 C6: the icon of a tree menu item (gray, or the tree's color for what it makes). */
function MenuIcon({ name, tone }: { name: UiIconName; tone?: "folder" | "markdown" | "clips" }) {
  return (
    <UiIcon
      className={`instructionContextMenuIcon${tone ? ` instructionContextMenuIcon--${tone}` : ""}`}
      name={name}
      size={16}
    />
  );
}

export function InstructionTree({
  loadRoots,
  onTreeReady,
  renameClipRef,
  selectedPath,
  onRelated,
  onReadFailure,
  onChooseInstructionRoot,
  onSelectFile,
  onEditFile,
  onPathChanged,
  onPathRemoved,
  focusToken = 0,
  onEnterDocument,
  onNotice,
  onError,
}: InstructionTreeProps) {
  const {
    roots,
    expanded,
    setExpanded,
    childrenByPath,
    loadingPaths,
    treeLoading,
    treeError,
    activePath,
    setActivePath,
    query,
    setQuery,
    searchResults,
    searching,
    searchError,
    searchIndex,
    setSearchIndex,
    instructionOrder,
    remapOrder,
    draggedPath,
    setDraggedPath,
    dropPath,
    setDropPath,
    rowRefs,
    searchInputRef,
    expandedRef,
    suppressTreeClickRef,
    loadDirectory,
    refreshTree,
    setFolderExpanded,
    visibleNodes,
    moveInstructionNode,
    openSearchResult: chooseSearchResult,
    handleSearchKeyDown,
    focusNode,
    focusSearchField,
  } = useInstructionTreeState({ loadRoots, selectedPath, onSelectFile, focusToken });
  useEffect(() => {
    if (!treeLoading) onTreeReady();
  }, [treeLoading, onTreeReady]);
  const [library, setLibrary] = useState(readLibrary);
  const [opened, setOpened] = useState<SectionId[]>(["folders"]);
  const [iconMenu, setIconMenu] = useState<{
    path: string;
    x: number;
    y: number;
    opener: HTMLElement | null;
  } | null>(null);
  const updateLibrary = (value: Library) => {
    setLibrary(value);
    try {
      localStorage.setItem(libraryKey, JSON.stringify(value));
    } catch {
      onError("サイドバーの設定を保存できませんでした");
    }
  };
  const chooseIcon = (path: string, icon?: ProjectIconId) => {
    const icons = { ...library.icons };
    if (icon) icons[pathKey(path)] = icon;
    else delete icons[pathKey(path)];
    updateLibrary({ ...library, icons });
    setIconMenu(null);
  };
  const toggleSection = (id: SectionId, open: boolean) =>
    setOpened((current) =>
      open ? [...new Set([...current, id])] : current.filter((s) => s !== id),
    );
  const [index, setIndex] = useState<InstructionEntry[]>([]);
  const [partial, setPartial] = useState(false);
  const [clipIndexVersion, setClipIndexVersion] = useState(0);
  useEffect(() => {
    let active = true;
    if (!roots.length) {
      setIndex([]);
      return;
    }
    // Every supported file has an extension. Keep the dedicated clip scan for large libraries.
    void searchInstructionFiles(".")
      .then(async (entries) => {
        if (!active) return;
        const limited = entries.length >= 500;
        const extra = limited ? await searchInstructionFiles(".clips").catch(() => []) : [];
        if (active) {
          setIndex([...entries, ...extra]);
          setPartial(limited);
        }
      })
      .catch(() => {
        if (active) {
          setIndex([]);
          setPartial(true);
        }
      });
    return () => {
      active = false;
    };
  }, [roots, clipIndexVersion]);
  const entries = Array.from(
    new Map(
      [...index, ...Object.values(childrenByPath).flat()]
        .filter(
          (entry) =>
            entry.kind === "file" &&
            roots.some((root) => root.available && isWithinPath(entry.path, root.path)),
        )
        .map((entry) => [pathKey(entry.path), entry]),
    ).values(),
  );
  useEffect(() => {
    const group = Object.values(childrenByPath).find((entries) =>
      entries.some((entry) => selectedPath && pathKey(entry.path) === pathKey(selectedPath)),
    );
    onRelated(
      (group ?? [])
        .filter(
          (entry) =>
            entry.kind === "file" &&
            (!selectedPath || pathKey(entry.path) !== pathKey(selectedPath)),
        )
        .slice(0, 4),
    );
  }, [childrenByPath, selectedPath, onRelated]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [operationDialog, setOperationDialog] = useState<OperationDialogState | null>(null);
  const [operationName, setOperationName] = useState("");
  const [operationExtension, setOperationExtension] = useState<"md" | "txt">("md");
  const [operationParent, setOperationParent] = useState("");
  const [operationError, setOperationError] = useState<string | null>(null);
  const [operationSubmitting, setOperationSubmitting] = useState(false);
  const [registeringRoot, setRegisteringRoot] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [projectLinkDialog, setProjectLinkDialog] = useState<ProjectLinkDialogState | null>(null);
  const [projectLinkSubmitting, setProjectLinkSubmitting] = useState(false);
  const [projectLinkError, setProjectLinkError] = useState<string | null>(null);
  // v1.8.0 G1 (利用者 2026-12-11「見て分かるので不要」「消えない」): what can be seen on the screen
  // (made, renamed, read, opened, removed) is not told at all; what cannot be seen (copied, linked
  // to a project) is told and goes away by itself.
  // v1.8.0 T1: both go to the app's toasts; a failure stays until its × is pressed.
  const showPassingNotice = onNotice;
  const showError = onError;
  // v1.8.0 T1: a folder of the tree that could not be read (the tree is still shown), told once
  // each time it happens.
  const showErrorRef = useRef(showError);
  showErrorRef.current = showError;
  const hasRoots = roots.length > 0;
  useEffect(() => {
    if (treeError && hasRoots) showErrorRef.current(treeError);
  }, [hasRoots, treeError]);
  // v1.8.0 C5: how to keep the replies bookmarklet in the browser.
  // v1.8.1 X1: which bookmark's dialog is open (the replies', or the X article's).
  const [bookmarklet, setBookmarklet] = useState<"replies" | "article" | null>(null);
  const contextMenuOpenerRef = useRef<HTMLElement | null>(null);
  const operationDialogRef = useRef<HTMLElement>(null);
  const operationNameRef = useRef<HTMLInputElement>(null);
  const projectLinkDialogRef = useRef<HTMLElement>(null);
  const projectLinkSelectRef = useRef<HTMLSelectElement>(null);
  const projectLinkSubmittingRef = useRef(false);
  const operationSubmittingRef = useRef(false);
  const projectLinkDialogOpen = Boolean(projectLinkDialog);

  const rootsRef = useRef(roots);
  rootsRef.current = roots;
  useEffect(() => {
    if (!operationDialog) return;
    setOperationName(operationDialog.initialName ?? "");
    setOperationExtension(operationDialog.extension === "txt" ? "txt" : "md");
    setOperationParent(
      operationDialog.parentPath ??
        rootsRef.current.filter((root) => root.available)[0]?.path ??
        "",
    );
    setOperationError(null);
    setOperationSubmitting(false);
    operationSubmittingRef.current = false;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => operationNameRef.current?.focus());
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!operationSubmittingRef.current) setOperationDialog(null);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        operationDialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled), select:not(:disabled)",
        ) ?? [],
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        operationDialogRef.current?.focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", closeOnEscape, true);
      opener?.focus();
    };
  }, [operationDialog]);

  useEffect(() => {
    if (!projectLinkDialogOpen) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => projectLinkSelectRef.current?.focus());
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !projectLinkSubmittingRef.current) {
        event.preventDefault();
        setProjectLinkDialog(null);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        projectLinkDialogRef.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), select:not(:disabled)",
        ) ?? [],
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown, true);
      opener?.focus();
    };
  }, [projectLinkDialogOpen]);

  const handleTreeKeyDown = async (event: KeyboardEvent<HTMLElement>, node: VisibleTreeNode) => {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const bounds = event.currentTarget.getBoundingClientRect();
      openContextMenu(node, bounds.left + 24, bounds.bottom);
      return;
    }
    const index = visibleNodes.findIndex((item) => pathKey(item.path) === pathKey(node.path));
    const nextNode = visibleNodes[index + 1];
    const previousNode = visibleNodes[index - 1];
    if (event.key === "Home" && visibleNodes[0]) {
      event.preventDefault();
      focusNode(visibleNodes[0].path);
      return;
    }
    const lastNode = visibleNodes[visibleNodes.length - 1];
    if (event.key === "End" && lastNode) {
      event.preventDefault();
      focusNode(lastNode.path);
      return;
    }
    if (event.key === "ArrowDown" && nextNode) {
      event.preventDefault();
      focusNode(nextNode.path);
      return;
    }
    if (event.key === "ArrowUp" && index === 0) {
      // P96-03: 一覧の先頭の行で ↑ を押すと検索欄へ戻る。
      event.preventDefault();
      focusSearchField();
      return;
    }
    if (event.key === "ArrowUp" && previousNode) {
      event.preventDefault();
      focusNode(previousNode.path);
      return;
    }
    if (node.kind === "file") {
      if (event.key === "ArrowRight") {
        // P96-03: ファイルの行で → を押すと本文へ移る(開いていなければ先に開く)。
        event.preventDefault();
        const opening = pathKey(selectedPath ?? "") !== pathKey(node.path);
        if (opening) onSelectFile(node.path);
        onEnterDocument?.(opening);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        onSelectFile(node.path);
      }
      return;
    }
    const isExpanded = Boolean(expanded[pathKey(node.path)]);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (!isExpanded) await setFolderExpanded(node.path, true);
      else if (nextNode?.parentPath === node.path) {
        focusNode(nextNode.path);
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (isExpanded) await setFolderExpanded(node.path, false);
      else if (node.parentPath) focusNode(node.parentPath);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      await setFolderExpanded(node.path, !isExpanded);
    }
  };

  const openContextMenu = (target: ContextTarget, x: number, y: number) => {
    contextMenuOpenerRef.current =
      (target.path ? rowRefs.current.get(pathKey(target.path)) : null) ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setActivePath(target.path || activePath);
    setContextMenu({
      target,
      x: Math.max(8, Math.min(x, Math.max(8, window.innerWidth - 220))),
      y: Math.max(8, Math.min(y, Math.max(8, window.innerHeight - 280))),
    });
  };

  const openCreateDialog = (
    kind: "create-file" | "create-folder" | "create-clips",
    parentPath?: string,
  ) => {
    if (!parentPath && !roots.some((root) => root.available)) {
      showError("設定から手順書フォルダを追加してください");
      return;
    }
    setContextMenu(null);
    setOperationDialog({ kind, parentPath, extension: "md" });
  };

  const registering = useRef(false);
  const registerFolderRef = useRef<() => Promise<void>>(async () => undefined);
  const registerInstructionFolder = async () => {
    if (registering.current) return;
    registering.current = true;
    setRegisteringRoot(true);
    try {
      const selected = await onChooseInstructionRoot();
      if (!selected) return;
      const loaded = await loadConfig();
      const folders = loaded.config.settings.instructionFolders;
      const alreadyRegistered = folders.some(
        (folder) => pathKey(folder) === pathKey(selected.path),
      );
      if (!alreadyRegistered) {
        if (folders.length >= INSTRUCTION_FOLDER_LIMIT) {
          showError(
            `手順書フォルダは最大${INSTRUCTION_FOLDER_LIMIT}件までです。登録を整理してください`,
          );
          return;
        }
        await saveConfigAndNotifyDashboard({
          ...loaded.config,
          settings: {
            ...loaded.config.settings,
            instructionFolders: [...folders, selected.path],
          },
        });
      }
      if (!(await refreshTree())) return;
      await loadDirectory(selected.path, true);
      toggleSection("folders", true);
      setExpanded((current) => ({ ...current, [pathKey(selected.path)]: selected.path }));
      setActivePath(selected.path);
      onNotice("手順書を読み込みました");
    } catch (error) {
      onReadFailure(
        `手順書フォルダを読み込めません: ${error instanceof Error ? error.message : String(error)}`,
        () => registerFolderRef.current(),
      );
    } finally {
      registering.current = false;
      setRegisteringRoot(false);
    }
  };
  registerFolderRef.current = registerInstructionFolder;

  const replaceExpandedPaths = (oldPath: string, newPath: string | null) => {
    const next: Record<string, string> = {};
    for (const path of Object.values(expandedRef.current)) {
      if (!isWithinPath(path, oldPath)) {
        next[pathKey(path)] = path;
        continue;
      }
      if (newPath) {
        const replacement = replacePathPrefix(path, oldPath, newPath) ?? newPath;
        next[pathKey(replacement)] = replacement;
      }
    }
    expandedRef.current = next;
    setExpanded(next);
  };

  // Saving can finish after the user has already opened another document.
  const pathChangedRef = useRef(onPathChanged);
  useLayoutEffect(() => {
    pathChangedRef.current = onPathChanged;
  }, [onPathChanged]);

  const renameEntry = async (
    targetPath: string,
    initialName: string,
    name: string,
    file: boolean,
  ) => {
    const change = file
      ? await renameInstructionFile(targetPath, name)
      : await renameInstructionFolder(targetPath, name);
    try {
      await updateInstructionReferences(change.oldPath, change.newPath);
    } catch (saveError) {
      try {
        if (file) {
          // initialName is already without its extension; cutting it again would drop "a.b" to "a".
          await renameInstructionFile(change.newPath, initialName);
        } else {
          await renameInstructionFolder(change.newPath, initialName);
        }
      } catch (rollbackError) {
        throw new Error(
          `config保存と名前の復元に失敗しました: ${String(saveError)} / ${String(rollbackError)}`,
          { cause: rollbackError },
        );
      }
      throw saveError;
    }
    replaceExpandedPaths(change.oldPath, change.newPath);
    updateLibrary(remapLibrary(library, change.oldPath, change.newPath));
    remapOrder(change.oldPath, change.newPath);
    pathChangedRef.current(change.oldPath, change.newPath);
    await refreshTree();
    setActivePath(change.newPath);
  };
  useImperativeHandle(renameClipRef, () => async (path, initialName, name) => {
    if (!selectedPath || pathKey(path) !== pathKey(selectedPath) || !isClipCollectionName(path))
      throw new Error("対象のクリップ集が変わりました");
    if (operationSubmittingRef.current) throw new Error("名前を変更中です");
    operationSubmittingRef.current = true;
    try {
      await renameEntry(path, initialName, name, true);
    } finally {
      operationSubmittingRef.current = false;
    }
  });

  const submitOperationDialog = async () => {
    if (!operationDialog || operationSubmitting || operationSubmittingRef.current) return false;
    const name = operationName.trim();
    if (!name) {
      setOperationError("名前を入力してください");
      return false;
    }
    if ([...name].length > 48) {
      setOperationError("名前は48文字以内で入力してください");
      return false;
    }
    if (
      (operationDialog.kind === "create-folder" || operationDialog.kind === "rename-folder") &&
      isClipCollectionName(name)
    ) {
      // v1.8.0 C1: `.clips` marks a clip collection; a folder with it would look like a broken one.
      setOperationError("フォルダの名前は .clips で終われません(クリップ集の印です)");
      return false;
    }
    setOperationSubmitting(true);
    operationSubmittingRef.current = true;
    setOperationError(null);
    try {
      if (operationDialog.kind === "create-file") {
        if (!operationParent) throw new Error("作成先フォルダを選んでください");
        const entry = await createInstructionFile(operationParent, name, operationExtension);
        toggleSection("folders", true);
        onSelectFile(entry.path);
        setActivePath(entry.path);
        setOperationDialog(null);
        try {
          await setFolderExpanded(operationParent, true);
          await loadDirectory(operationParent, true);
        } catch (error) {
          showError(
            `${entry.name}は作成しましたが、一覧を再読み込みできませんでした: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        return true;
      } else if (operationDialog.kind === "create-clips") {
        if (!operationParent) throw new Error("作成先フォルダを選んでください");
        const entry = await createClipCollection(operationParent, name);
        toggleSection("clips", true);
        onSelectFile(entry.path);
        setActivePath(entry.path);
        setOperationDialog(null);
        try {
          await setFolderExpanded(operationParent, true);
          await loadDirectory(operationParent, true);
        } catch (error) {
          showError(
            `クリップ集「${name}」は作成しましたが、一覧を再読み込みできませんでした: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        return true;
      } else if (operationDialog.kind === "create-folder") {
        if (!operationParent) throw new Error("作成先フォルダを選んでください");
        const entry = await createInstructionFolder(operationParent, name);
        toggleSection("folders", true);
        setActivePath(entry.path);
        setOperationDialog(null);
        try {
          await setFolderExpanded(operationParent, true);
          await loadDirectory(operationParent, true);
          await setFolderExpanded(entry.path, true);
        } catch (error) {
          showError(
            `${entry.name}フォルダは作成しましたが、一覧を再読み込みできませんでした: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        return true;
      } else {
        const targetPath = operationDialog.targetPath;
        if (!targetPath) throw new Error("名前を変更する項目がありません");
        await renameEntry(
          targetPath,
          operationDialog.initialName ?? "",
          name,
          operationDialog.kind === "rename-file",
        );
      }
      setOperationDialog(null);
      return true;
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setOperationSubmitting(false);
      operationSubmittingRef.current = false;
    }
  };

  const prepareUnregisterConfirmation = async (target: VisibleTreeNode) => {
    setContextMenu(null);
    try {
      const root = matchingRoot(target.path, roots);
      if (!root) throw new Error("登録元の手順書フォルダを確認できません");
      const rootTarget: VisibleTreeNode = {
        path: root.path,
        name: root.name,
        kind: "root",
        level: 1,
        parentPath: null,
        available: root.available,
        error: root.error,
      };
      const loaded = await loadConfig();
      const referenced = rewriteProjectReferences(loaded.config, root.path, null).projectNames;
      setConfirmState({
        target: rootTarget,
        message: referenced.length
          ? `PC上のフォルダは削除しません。紐付けを解除するプロジェクト: ${referenced.join("、")}`
          : "PC上のフォルダは削除しません。",
      });
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const runConfirmedOperation = async () => {
    if (!confirmState) return false;
    const { target } = confirmState;
    await updateInstructionReferences(target.path, null, true);
    replaceExpandedPaths(target.path, null);
    updateLibrary(remapLibrary(library, target.path, null));
    onPathRemoved(target.path);
    await refreshTree();
    return true;
  };

  const openProjectLinkDialog = async (target: VisibleTreeNode) => {
    const loaded = await loadConfig();
    const projects = loaded.config.projects
      .filter((project) => project.nextStep?.text.trim())
      .filter((project) => !sourceLockedByUnfinishedToday(loaded.config, `project:${project.id}`))
      .map((project) => ({
        id: project.id,
        name: project.name,
        nextStepText: project.nextStep?.text.trim() ?? "",
        colorId: resolveProjectColorId(project.id, project.colorId),
        instructionPath: project.nextStep?.instructionPath,
      }));
    const linkedProject = projects.find(
      (project) =>
        project.instructionPath && pathKey(project.instructionPath) === pathKey(target.path),
    );
    setProjectLinkSubmitting(false);
    projectLinkSubmittingRef.current = false;
    setProjectLinkError(null);
    setProjectLinkDialog({
      path: target.path,
      name: target.name,
      projectId: linkedProject?.id ?? projects[0]?.id ?? "",
      projects,
    });
  };

  const submitProjectLink = async () => {
    if (!projectLinkDialog || projectLinkSubmitting) return;
    setProjectLinkSubmitting(true);
    projectLinkSubmittingRef.current = true;
    setProjectLinkError(null);
    try {
      const loaded = await loadConfig();
      const project = loaded.config.projects.find(
        (candidate) =>
          candidate.id === projectLinkDialog.projectId && candidate.nextStep?.text.trim(),
      );
      if (!project) throw new Error("選択した次の一手が見つかりません。再度選択してください");
      if (sourceLockedByUnfinishedToday(loaded.config, `project:${project.id}`)) {
        throw new Error(SOURCE_LOCK_REASON);
      }
      await saveConfigAndNotifyDashboard({
        ...loaded.config,
        projects: loaded.config.projects.map((candidate) =>
          candidate.id === project.id && candidate.nextStep
            ? {
                ...candidate,
                nextStep: {
                  ...candidate.nextStep,
                  instructionPath: projectLinkDialog.path,
                  instructionOpenOnStart: true,
                },
              }
            : candidate,
        ),
      });
      setProjectLinkDialog(null);
      showPassingNotice(`${projectLinkDialog.name}を「${project.name}」の次の一手に紐づけました`);
    } catch (error) {
      setProjectLinkError(
        `手順書を紐づけられません: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setProjectLinkSubmitting(false);
      projectLinkSubmittingRef.current = false;
    }
  };

  const runContextAction = async (action: string, target: ContextTarget) => {
    setContextMenu(null);
    try {
      if (action === "create-file") {
        openCreateDialog(
          "create-file",
          target.kind === "root" || target.kind === "folder" ? target.path : undefined,
        );
      } else if (action === "create-folder") {
        openCreateDialog(
          "create-folder",
          target.kind === "root" || target.kind === "folder" ? target.path : undefined,
        );
      } else if (action === "create-clips") {
        openCreateDialog(
          "create-clips",
          target.kind === "root" || target.kind === "folder" ? target.path : undefined,
        );
      } else if (action === "open" && target.kind === "file") {
        onSelectFile(target.path);
      } else if (
        action === "edit" &&
        target.kind === "file" &&
        isEditableInstruction(target.name)
      ) {
        onEditFile(target.path);
      } else if (action === "link-project" && target.kind === "file") {
        await openProjectLinkDialog(target);
      } else if (action === "rename" && target.kind !== "blank" && target.kind !== "root") {
        setOperationDialog({
          kind: target.kind === "file" ? "rename-file" : "rename-folder",
          targetPath: target.path,
          initialName: target.kind === "file" ? fileStem(target.name) : target.name,
          extension: target.kind === "file" ? instructionExtension(target.name) : undefined,
        });
      } else if (action === "external" && target.kind === "file") {
        await openInstructionInDefaultEditor(target.path);
      } else if (action === "explorer" && target.kind !== "blank") {
        // A clip collection is a folder: Explorer opens it (clips.md and media are inside).
        if (target.kind === "file" && !isClipCollectionName(target.name)) {
          await revealInstructionInExplorer(target.path);
        } else {
          await openInstructionFolder(target.path);
        }
      } else if (action === "bookmarklet") {
        setBookmarklet("replies");
      } else if (action === "articleBookmarklet") {
        setBookmarklet("article");
      } else if (action === "reload") {
        if (target.kind === "root" || target.kind === "folder") {
          await loadDirectory(target.path, true);
          await setFolderExpanded(target.path, true);
          setClipIndexVersion((version) => version + 1);
        } else {
          await refreshTree();
        }
      } else if (action === "unregister" && target.kind !== "blank") {
        await prepareUnregisterConfirmation(target);
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const hasQuery = query.trim().length > 0;
  const selectedProjectLinkTarget =
    projectLinkDialog?.projects.find((project) => project.id === projectLinkDialog.projectId) ??
    null;

  const reducedMotion = useReducedMotion() ?? false;

  const treeDrag = useLibraryDrag((_, source, target, after) => {
    moveInstructionNode(source.slice(5), target.slice(5), after);
  });
  const rowProps = {
    bindDrag: treeDrag.bind,
    icons: library.icons,
    onIcon: (path: string, opener: HTMLElement) => {
      const bounds = opener.getBoundingClientRect();
      setIconMenu({ path, opener, x: bounds.left, y: bounds.bottom + 3 });
    },
    expanded,
    selectedPath,
    loadingPaths,
    draggedPath,
    setDraggedPath,
    dropPath,
    setDropPath,
    activePath,
    setActivePath,
    suppressTreeClickRef,
    rowRefs,
    visibleNodes,
    onSelectFile,
    setFolderExpanded,
    moveInstructionNode,
    openContextMenu,
    handleTreeKeyDown,
  };

  const makeTreeNode = (
    entry: InstructionEntry,
    level: number,
    parent: string,
  ): VisibleTreeNode => ({
    path: entry.path,
    name: entry.name,
    kind: entry.kind,
    level,
    parentPath: parent,
    available: true,
  });

  // Each folder's children sit in one box that opens and closes like the main sidebar's groups.
  const renderTreeChildren = (node: VisibleTreeNode) => {
    const key = pathKey(node.path);
    const entries = childrenByPath[key];
    const open =
      node.available && Boolean(expanded[key]) && (node.kind === "root" || node.kind === "folder");
    const rows = entries
      ? orderEntries(entries, instructionOrder[key] ?? []).map((entry) =>
          makeTreeNode(entry, node.level + 1, node.path),
        )
      : [];
    return (
      <AnimatePresence initial={false}>
        {open && entries ? (
          <motion.div
            animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
            className="instructionTreeGroup"
            style={{ "--branch-level": Math.min(node.level, 8) } as CSSProperties}
            exit={
              reducedMotion
                ? { height: 0, opacity: 0 }
                : { height: 0, opacity: 0, overflow: "hidden" }
            }
            initial={reducedMotion ? false : { height: 0, opacity: 0, overflow: "hidden" }}
            key="items"
            role="group"
            transition={reducedMotion ? { duration: 0 } : springCollapse}
          >
            {rows.map((row, index) => (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                key={row.path}
                data-library-id={"tree:" + row.path}
                data-dragging={treeDrag.source === "tree:" + row.path || undefined}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { delay: Math.min(index * staggerStep, staggerMax), duration: 0.12 }
                }
              >
                <InstructionTreeRow node={row} {...rowProps} />
                {row.kind === "folder" ? renderTreeChildren(row) : null}
              </motion.div>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    );
  };

  const renderTreeLevel = () => {
    const orderedRoots = orderEntries(roots, instructionOrder[ROOT_ORDER_KEY] ?? []);
    return orderedRoots.map((root) => {
      const node: VisibleTreeNode = {
        path: root.path,
        name: root.name,
        kind: "root",
        level: 1,
        parentPath: null,
        available: root.available,
        error: root.error,
      };
      return (
        <div
          key={root.path}
          data-library-id={"tree:" + root.path}
          data-dragging={treeDrag.source === "tree:" + root.path || undefined}
        >
          <InstructionTreeRow node={node} {...rowProps} />
          {renderTreeChildren(node)}
        </div>
      );
    });
  };

  return (
    <div className="instructionTreePanel">
      {treeDrag.ghost}
      <div className="instructionTreeTools">
        <label className="instructionSearchField">
          <span className="srOnly">手順書名またはフォルダ名を検索</span>
          <UiIcon name="search" size={16} />
          <input
            autoComplete="off"
            aria-activedescendant={
              hasQuery && searchResults.length
                ? `instruction-search-result-${searchIndex}`
                : undefined
            }
            aria-controls="instruction-tree-results"
            aria-expanded={hasQuery}
            aria-autocomplete="list"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                searchResults[searchIndex]?.kind === "folder" &&
                !e.nativeEvent.isComposing
              )
                toggleSection("folders", true);
              handleSearchKeyDown(e);
            }}
            placeholder="手順書を検索"
            ref={searchInputRef}
            role="combobox"
            type="search"
            value={query}
          />
        </label>
        <button
          className="instructionTreeLoad"
          aria-label="フォルダを読み込む"
          disabled={treeLoading || registeringRoot || roots.length >= INSTRUCTION_FOLDER_LIMIT}
          onClick={() => void registerInstructionFolder()}
          {...tip(
            roots.length >= INSTRUCTION_FOLDER_LIMIT
              ? `手順書フォルダは最大${INSTRUCTION_FOLDER_LIMIT}件です`
              : undefined,
          )}
          type="button"
        >
          <UiIcon name="folder" size={16} />
          <span>フォルダを読み込む</span>
          <span className="instructionTreeLoadShort">読み込む</span>
        </button>
        <button
          aria-label="手順書一覧を再読み込み"
          className="instructionTreeRefresh"
          disabled={treeLoading}
          onClick={() => void refreshTree()}
          {...tip("一覧を再読み込み")}
          type="button"
        >
          <UiIcon name="refresh" size={16} />
        </button>
      </div>

      <div
        className="instructionTreeScroll app-scrollbar"
        id="instruction-tree-results"
        onContextMenu={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          openContextMenu({ kind: "blank", path: "", name: "" }, event.clientX, event.clientY);
        }}
      >
        {hasQuery ? (
          <div aria-busy={searching} aria-label="手順書の検索結果" role="listbox">
            {searching ? <div className="instructionTreeMessage">検索しています</div> : null}
            {!searching && searchError ? (
              <div className="instructionTreeMessage instructionTreeMessage--error" role="alert">
                {searchError}
              </div>
            ) : null}
            {!searching && !searchError && searchResults.length === 0 ? (
              <div className="instructionTreeMessage">一致する手順書はありません</div>
            ) : null}
            {!searching
              ? searchResults.map((entry, index) => (
                  <button
                    aria-selected={index === searchIndex}
                    className={`instructionSearchResult${index === searchIndex ? " instructionSearchResult--active" : ""}`}
                    id={`instruction-search-result-${index}`}
                    key={entry.path}
                    onClick={() => {
                      if (entry.kind === "folder") toggleSection("folders", true);
                      chooseSearchResult(entry);
                    }}
                    onMouseEnter={() => setSearchIndex(index)}
                    role="option"
                    type="button"
                  >
                    <span className="instructionSearchResultName">
                      <span
                        aria-hidden="true"
                        className={
                          entry.kind === "folder"
                            ? undefined
                            : `instructionFileIcon instructionFileIcon--${instructionFileTone(entry.name)}`
                        }
                      >
                        {entry.kind === "folder" && library.icons[pathKey(entry.path)] ? (
                          <ProjectIcon iconId={library.icons[pathKey(entry.path)] ?? "folder"} />
                        ) : (
                          <UiIcon
                            name={
                              entry.kind === "folder" ? "folder" : instructionFileIcon(entry.name)
                            }
                            size={16}
                          />
                        )}
                      </span>
                      <strong>{entry.name}</strong>
                    </span>
                    <span>{resultBreadcrumb(entry, roots)}</span>
                  </button>
                ))
              : null}
          </div>
        ) : treeLoading ? (
          <div className="instructionTreeMessage" role="status">
            一覧を読み込んでいます
          </div>
        ) : treeError && roots.length === 0 ? (
          <div className="instructionTreeMessage instructionTreeMessage--error" role="alert">
            {treeError}
          </div>
        ) : roots.length === 0 ? (
          <div className="instructionTreeMessage">
            <strong>手順書フォルダが未登録です</strong>
            <span>Markdown・Text・HTML・MHTML・画像のZIPをまとめたフォルダを読み込めます。</span>
          </div>
        ) : (
          <InstructionLibrary
            library={library}
            update={updateLibrary}
            entries={entries}
            roots={roots.length}
            open={opened}
            toggle={toggleSection}
            create={openCreateDialog}
            select={onSelectFile}
            selectedPath={selectedPath}
            reducedMotion={reducedMotion}
            partial={partial}
            menu={(entry, x, y) =>
              openContextMenu(
                makeTreeNode(entry, 1, entry.path.slice(0, -entry.name.length - 1)),
                x,
                y,
              )
            }
          >
            <div aria-label="手順書フォルダ" role="tree">
              {renderTreeLevel()}
            </div>
          </InstructionLibrary>
        )}
      </div>

      {iconMenu && (
        <ContextMenu
          ariaLabel="フォルダのアイコン"
          className="instructionContextMenu libraryIconMenu"
          x={iconMenu.x}
          y={iconMenu.y}
          opener={iconMenu.opener}
          onClose={() => setIconMenu(null)}
        >
          {PROJECT_ICON_IDS.map((id) => (
            <button
              key={id}
              aria-label={PROJECT_ICON_LABELS[id]}
              {...tip(PROJECT_ICON_LABELS[id])}
              aria-pressed={library.icons[pathKey(iconMenu.path)] === id}
              type="button"
              role="menuitem"
              onClick={() => chooseIcon(iconMenu.path, id)}
            >
              <ProjectIcon iconId={id} />
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => chooseIcon(iconMenu.path)}>
            標準に戻す
          </button>
        </ContextMenu>
      )}
      {contextMenu ? (
        <ContextMenu
          ariaLabel="手順書操作"
          className="instructionContextMenu"
          onClose={() => setContextMenu(null)}
          opener={contextMenuOpenerRef.current}
          x={contextMenu.x}
          y={contextMenu.y}
        >
          {contextMenu.target.kind === "file" ? (
            <>
              <button
                onClick={() => void runContextAction("open", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name={instructionFileIcon(contextMenu.target.name)} />
                開く
              </button>
              {isEditableInstruction(contextMenu.target.name) ? (
                <button
                  onClick={() => void runContextAction("edit", contextMenu.target)}
                  role="menuitem"
                  type="button"
                >
                  <MenuIcon name="edit" />
                  編集
                </button>
              ) : null}
              <button
                onClick={() => void runContextAction("link-project", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="link" />
                次の一手に紐づける
              </button>
              <button
                onClick={() => void runContextAction("rename", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="rename" />
                名前を変更
              </button>
              {isClipCollectionName(contextMenu.target.name) ? null : (
                <button
                  onClick={() => void runContextAction("external", contextMenu.target)}
                  role="menuitem"
                  type="button"
                >
                  <MenuIcon name="external" />
                  {isHtmlLikeInstruction(contextMenu.target.name)
                    ? "ブラウザで開く"
                    : "既定のアプリで開く"}
                </button>
              )}
              <button
                onClick={() => void runContextAction("explorer", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="folder" />
                {isClipCollectionName(contextMenu.target.name)
                  ? "エクスプローラーで開く"
                  : "エクスプローラーで表示"}
              </button>
              {isClipCollectionName(contextMenu.target.name) ? (
                <button
                  onClick={() => void runContextAction("bookmarklet", contextMenu.target)}
                  role="menuitem"
                  type="button"
                >
                  <MenuIcon name="bolt" />
                  返信をまとめて取り込む(ブックマーク)
                </button>
              ) : null}
              {isClipCollectionName(contextMenu.target.name) ? (
                <button
                  onClick={() => void runContextAction("articleBookmarklet", contextMenu.target)}
                  role="menuitem"
                  type="button"
                >
                  <MenuIcon name="bolt" />
                  {X_ARTICLE_BOOKMARKLET_TITLE}
                </button>
              ) : null}
              <button
                className="instructionContextMenuDanger"
                onClick={() => void runContextAction("unregister", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="unlink" />
                登録を解除
              </button>
            </>
          ) : contextMenu.target.kind === "root" ? (
            <>
              <button
                onClick={() => void runContextAction("create-file", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="book" tone="markdown" />
                新しい手順書
              </button>
              <button
                onClick={() => void runContextAction("create-folder", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="folder" tone="folder" />
                新しいフォルダ
              </button>
              <button
                onClick={() => void runContextAction("create-clips", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="clips" tone="clips" />
                新しいクリップ集
              </button>
              <button
                onClick={() => void runContextAction("explorer", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="folder" />
                エクスプローラーで開く
              </button>
              <button
                onClick={() => void runContextAction("reload", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="refresh" />
                再読み込み
              </button>
              <button
                className="instructionContextMenuDanger"
                onClick={() => void runContextAction("unregister", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="unlink" />
                登録を解除
              </button>
            </>
          ) : contextMenu.target.kind === "folder" ? (
            <>
              <button
                onClick={() => void runContextAction("create-file", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="book" tone="markdown" />
                新しい手順書
              </button>
              <button
                onClick={() => void runContextAction("create-folder", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="folder" tone="folder" />
                新しいフォルダ
              </button>
              <button
                onClick={() => void runContextAction("create-clips", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="clips" tone="clips" />
                新しいクリップ集
              </button>
              <button
                onClick={() => void runContextAction("rename", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="rename" />
                名前を変更
              </button>
              <button
                onClick={() => void runContextAction("explorer", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="folder" />
                エクスプローラーで開く
              </button>
              <button
                className="instructionContextMenuDanger"
                onClick={() => void runContextAction("unregister", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="unlink" />
                登録を解除
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => void runContextAction("create-file", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="book" tone="markdown" />
                新しい手順書
              </button>
              <button
                onClick={() => void runContextAction("create-folder", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="folder" tone="folder" />
                新しいフォルダ
              </button>
              <button
                onClick={() => void runContextAction("create-clips", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="clips" tone="clips" />
                新しいクリップ集
              </button>
              <button
                onClick={() => void runContextAction("reload", contextMenu.target)}
                role="menuitem"
                type="button"
              >
                <MenuIcon name="refresh" />
                再読み込み
              </button>
            </>
          )}
          {(contextMenu.target.kind === "root" || contextMenu.target.kind === "folder") && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIconMenu({
                  path: contextMenu.target.path,
                  x: contextMenu.x,
                  y: contextMenu.y,
                  opener: contextMenuOpenerRef.current,
                });
                setContextMenu(null);
              }}
            >
              <MenuIcon name="grid" />
              アイコンを変更
            </button>
          )}
        </ContextMenu>
      ) : null}

      <ConfirmDialog
        cancelLabel="閉じる"
        confirmLabel="ブックマーク用にコピー"
        {...(bookmarklet === "article" ? X_ARTICLE_BOOKMARKLET_HELP : BOOKMARKLET_HELP)}
        onCancel={() => setBookmarklet(null)}
        onConfirm={async () => {
          if (!navigator.clipboard?.writeText) throw new Error("clipboard API is not available");
          await navigator.clipboard.writeText(
            bookmarklet === "article" ? xArticleBookmarkletUrl() : repliesBookmarkletUrl(),
          );
          showPassingNotice(BOOKMARKLET_COPIED);
          return true;
        }}
        open={bookmarklet !== null}
        title={bookmarklet === "article" ? X_ARTICLE_BOOKMARKLET_TITLE : BOOKMARKLET_TITLE}
        tone="normal"
      />

      <InstructionTreeDialogs
        roots={roots}
        operationDialog={operationDialog}
        setOperationDialog={setOperationDialog}
        operationDialogRef={operationDialogRef}
        operationName={operationName}
        setOperationName={setOperationName}
        operationNameRef={operationNameRef}
        operationExtension={operationExtension}
        setOperationExtension={setOperationExtension}
        operationParent={operationParent}
        setOperationParent={setOperationParent}
        operationError={operationError}
        operationSubmitting={operationSubmitting}
        submitOperationDialog={submitOperationDialog}
        projectLinkDialog={projectLinkDialog}
        setProjectLinkDialog={setProjectLinkDialog}
        projectLinkDialogRef={projectLinkDialogRef}
        projectLinkSelectRef={projectLinkSelectRef}
        projectLinkSubmitting={projectLinkSubmitting}
        projectLinkError={projectLinkError}
        setProjectLinkError={setProjectLinkError}
        submitProjectLink={submitProjectLink}
        selectedProjectLinkTarget={selectedProjectLinkTarget}
        confirmState={confirmState}
        setConfirmState={setConfirmState}
        runConfirmedOperation={runConfirmedOperation}
      />
    </div>
  );
}
