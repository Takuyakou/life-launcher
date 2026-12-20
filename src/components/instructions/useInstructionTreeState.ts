import type { KeyboardEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { INSTRUCTION_RELOAD_TREE_EVENT } from "../../instructionWindow";
import {
  listInstructionDirectory,
  searchInstructionFiles,
} from "../../tauri";
import type { InstructionEntry, InstructionRoot } from "../../types";
import {
  INSTRUCTION_ORDER_KEY,
  ROOT_ORDER_KEY,
  pathKey,
  isWithinPath,
  parentPath,
  readExpandedFolders,
  writeExpandedFolders,
  matchingRoot,
  readInstructionOrder,
  replacePathPrefix,
  orderEntries,
  type VisibleTreeNode,
} from "./instructionTreeUtils";

type InstructionTreeStateInput = {
  loadRoots: () => Promise<InstructionRoot[]>;
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
  focusToken: number;
};

/** The tree's own state: roots and folders, which folders are open, search, the saved order and focus. */
export function useInstructionTreeState({
  loadRoots,
  selectedPath,
  onSelectFile,
  focusToken,
}: InstructionTreeStateInput) {
  const [roots, setRoots] = useState<InstructionRoot[]>([]);
  const [expanded, setExpanded] = useState<Record<string, string>>(readExpandedFolders);
  const [childrenByPath, setChildrenByPath] = useState<Record<string, InstructionEntry[]>>({});
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
  const [treeLoading, setTreeLoading] = useState(true);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<InstructionEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchIndex, setSearchIndex] = useState(0);
  const [instructionOrder, setInstructionOrder] = useState(readInstructionOrder);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [dropPath, setDropPath] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const searchInputRef = useRef<HTMLInputElement>(null);
  // P96-03: ビューアーを開いたとき・窓が前に出たときに一覧へフォーカスを置く。
  // 行がまだ読めていないときは、行ができた時点で置く。
  const autoFocusPendingRef = useRef(false);
  const loadingRef = useRef(new Set<string>());
  const searchGeneration = useRef(0);
  const expandedRef = useRef(expanded);
  const suppressTreeClickRef = useRef(false);

  const treeGeneration = useRef(0);
  const directoryRequests = useRef(new Map<string, number>());
  const loadDirectory = useCallback(async (path: string, force = false) => {
    const key = pathKey(path);
    if (!force && loadingRef.current.has(key)) return;
    const request = (directoryRequests.current.get(key) ?? 0) + 1;
    const generation = treeGeneration.current;
    directoryRequests.current.set(key, request);
    loadingRef.current.add(key);
    setLoadingPaths((current) => new Set(current).add(key));
    try {
      const entries = await listInstructionDirectory(path);
      if (generation === treeGeneration.current && directoryRequests.current.get(key) === request) {
        setChildrenByPath((current) => ({ ...current, [key]: entries }));
      }
    } catch (error) {
      if (generation === treeGeneration.current && directoryRequests.current.get(key) === request) throw error;
    } finally {
      if (directoryRequests.current.get(key) === request) {
        loadingRef.current.delete(key);
        setLoadingPaths((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    }
  }, []);

  const refreshTree = useCallback(async () => {
    const generation = ++treeGeneration.current;
    const before = new Map(directoryRequests.current);
    setTreeLoading(true);
    setTreeError(null);
    try {
      const nextRoots = await loadRoots();
      if (generation !== treeGeneration.current) return false;
      const savedFolders = Object.values(expandedRef.current).filter((path) =>
        nextRoots.some((root) => root.available && isWithinPath(path, root.path)),
      );
      const restoredChildren: Record<string, InstructionEntry[]> = {};
      for (let index = 0; index < savedFolders.length; index += 8) {
        const batch = savedFolders.slice(index, index + 8);
        const results = await Promise.all(
          batch.map(async (path) => {
            try {
              return [pathKey(path), await listInstructionDirectory(path)] as const;
            } catch {
              return null;
            }
          }),
        );
        if (generation !== treeGeneration.current) return false;
        for (const item of results) {
          if (item) restoredChildren[item[0]] = item[1];
        }
      }
      setRoots(nextRoots);
      setChildrenByPath(current => {
        const merged = { ...restoredChildren };
        for (const [key, children] of Object.entries(current)) {
          if (before.get(key) !== directoryRequests.current.get(key) && expandedRef.current[key]) merged[key] = children;
        }
        return merged;
      });
      setActivePath((current) => current ?? nextRoots[0]?.path ?? null);
      return true;
    } catch (error) {
      if (generation !== treeGeneration.current) return false;
      setRoots([]);
      setTreeError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      if (generation === treeGeneration.current) setTreeLoading(false);
    }
  }, [loadRoots]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void refreshTree();
  }, [refreshTree]);

  useEffect(() => {
    let disposed = false;
    const unlistenPromise = listen(INSTRUCTION_RELOAD_TREE_EVENT, () => {
      if (!disposed) void refreshTree();
    });
    return () => {
      disposed = true;
      unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [refreshTree]);

  useEffect(() => {
    expandedRef.current = expanded;
    writeExpandedFolders(expanded);
  }, [expanded]);

  const setFolderExpanded = useCallback(
    async (path: string, shouldExpand: boolean) => {
      const key = pathKey(path);
      if (!shouldExpand) {
        setExpanded((current) => {
          const next = { ...current };
          delete next[key];
          return next;
        });
        return;
      }
      setExpanded((current) => ({ ...current, [key]: path }));
      if (!childrenByPath[key]) {
        try {
          await loadDirectory(path);
          setTreeError(null);
        } catch (error) {
          setTreeError(error instanceof Error ? error.message : String(error));
        }
      }
    },
    [childrenByPath, loadDirectory],
  );

  const visibleNodes = useMemo(() => {
    const result: VisibleTreeNode[] = [];
    const appendChildren = (path: string, level: number) => {
      const entries = childrenByPath[pathKey(path)] ?? [];
      const orderedEntries = orderEntries(entries, instructionOrder[pathKey(path)] ?? []);
      for (const entry of orderedEntries) {
        result.push({
          path: entry.path,
          name: entry.name,
          kind: entry.kind,
          level,
          parentPath: path,
          available: true,
        });
        if (entry.kind === "folder" && expanded[pathKey(entry.path)]) {
          appendChildren(entry.path, level + 1);
        }
      }
    };
    const orderedRoots = orderEntries(roots, instructionOrder[ROOT_ORDER_KEY] ?? []);
    for (const root of orderedRoots) {
      result.push({
        path: root.path,
        name: root.name,
        kind: "root",
        level: 1,
        parentPath: null,
        available: root.available,
        error: root.error,
      });
      if (root.available && expanded[pathKey(root.path)]) appendChildren(root.path, 2);
    }
    return result;
  }, [childrenByPath, expanded, instructionOrder, roots]);

  const remapOrder = (from: string, to: string) => {
    setInstructionOrder(current => Object.fromEntries(
      Object.entries(current).map(([parent, list]) => [
        pathKey(replacePathPrefix(parent, from, to) ?? parent),
        list.map(path => replacePathPrefix(path, from, to) ?? path),
      ]),
    ));
  };
  const lastOrder = useRef(instructionOrder);
  useEffect(() => {
    if (lastOrder.current === instructionOrder) return;
    lastOrder.current = instructionOrder;
    try {
      window.localStorage.setItem(INSTRUCTION_ORDER_KEY, JSON.stringify(instructionOrder));
    } catch {
      // Keep the in-memory order if storage is unavailable.
    }
  }, [instructionOrder]);
  const moveInstructionNode = (sourcePath: string, targetPath: string, after?: boolean) => {
    const source = visibleNodes.find((node) => pathKey(node.path) === pathKey(sourcePath));
    const target = visibleNodes.find((node) => pathKey(node.path) === pathKey(targetPath));
    if (
      !source ||
      !target ||
      pathKey(source.parentPath ?? "") !== pathKey(target.parentPath ?? "")
    ) {
      return;
    }
    const parentKey = source.parentPath ? pathKey(source.parentPath) : ROOT_ORDER_KEY;
    const siblings: Array<{ path: string }> = source.parentPath
      ? (childrenByPath[pathKey(source.parentPath)] ?? [])
      : roots;
    const ordered = orderEntries(siblings, instructionOrder[parentKey] ?? []);
    const sourceIndex = ordered.findIndex((entry) => pathKey(entry.path) === pathKey(source.path));
    const targetIndex = ordered.findIndex((entry) => pathKey(entry.path) === pathKey(target.path));
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
    const [moved] = ordered.splice(sourceIndex, 1);
    if (!moved) return;
    const destination = after === undefined ? targetIndex : targetIndex + Number(after) - Number(sourceIndex < targetIndex);
    ordered.splice(destination, 0, moved);
    setInstructionOrder((current) => {
      const next = { ...current, [parentKey]: ordered.map((entry) => entry.path) };
      return next;
    });
  };

  useEffect(() => {
    if (activePath && visibleNodes.some((node) => pathKey(node.path) === pathKey(activePath))) {
      return;
    }
    setActivePath(visibleNodes[0]?.path ?? null);
  }, [activePath, visibleNodes]);

  useEffect(() => {
    const trimmed = query.trim();
    searchGeneration.current += 1;
    const generation = searchGeneration.current;
    if (!trimmed) {
      setSearchResults([]);
      setSearchError(null);
      setSearching(false);
      setSearchIndex(0);
      return;
    }
    setSearching(true);
    const timeout = window.setTimeout(() => {
      void searchInstructionFiles(trimmed)
        .then((results) => {
          if (generation !== searchGeneration.current) return;
          setSearchResults(results);
          setSearchError(null);
          setSearchIndex(0);
        })
        .catch((error) => {
          if (generation !== searchGeneration.current) return;
          setSearchResults([]);
          setSearchError(error instanceof Error ? error.message : String(error));
        })
        .finally(() => {
          if (generation === searchGeneration.current) setSearching(false);
        });
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [query]);

  const revealFolder = useCallback(
    async (folderPath: string) => {
      const root = matchingRoot(folderPath, roots);
      if (!root) return;
      const chain: string[] = [];
      let cursor: string | null = folderPath;
      while (cursor && isWithinPath(cursor, root.path)) {
        chain.unshift(cursor);
        if (pathKey(cursor) === pathKey(root.path)) break;
        cursor = parentPath(cursor);
      }
      const additions = chain.reduce<Record<string, string>>((result, path) => {
        result[pathKey(path)] = path;
        return result;
      }, {});
      setExpanded((current) => ({ ...current, ...additions }));
      for (const path of chain) {
        try {
          await loadDirectory(path);
        } catch (error) {
          setTreeError(error instanceof Error ? error.message : String(error));
          break;
        }
      }
      setActivePath(folderPath);
      setQuery("");
      window.requestAnimationFrame(() => rowRefs.current.get(pathKey(folderPath))?.focus());
    },
    [loadDirectory, roots],
  );

  const openSearchResult = (entry: InstructionEntry) => {
    if (entry.kind === "file") {
      onSelectFile(entry.path);
      return;
    }
    void revealFolder(entry.path);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setQuery("");
      return;
    }
    // P96-03: 何も入力していないときの ↓ は、一覧の行へ移る(入力中は今までどおり検索結果の選択)。
    if (event.key === "ArrowDown" && !query.trim()) {
      event.preventDefault();
      focusOpenFileOrFirstRow();
      return;
    }
    if (!searchResults.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setSearchIndex(
        (current) => (current + direction + searchResults.length) % searchResults.length,
      );
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const entry = searchResults[searchIndex] ?? searchResults[0];
      if (entry) openSearchResult(entry);
    }
  };

  const focusNode = (path: string) => {
    setActivePath(path);
    rowRefs.current.get(pathKey(path))?.focus();
  };

  const focusSearchField = () => {
    searchInputRef.current?.focus();
  };

  /** 開いているファイルの行、なければ一覧の先頭の行へフォーカスを置く。 */
  const focusOpenFileOrFirstRow = () => {
    const target =
      (selectedPath && rowRefs.current.has(pathKey(selectedPath)) ? selectedPath : null) ??
      visibleNodes[0]?.path ??
      null;
    if (!target) return false;
    focusNode(target);
    return true;
  };

  useEffect(() => {
    if (focusToken) autoFocusPendingRef.current = true;
  }, [focusToken]);

  // 行ができた時点で、どこにもフォーカスが無ければ一覧へ置く(開いた直後・窓が前に出たとき)。
  useEffect(() => {
    if (!autoFocusPendingRef.current || visibleNodes.length === 0) return;
    const active = document.activeElement;
    if (active && active !== document.body) {
      autoFocusPendingRef.current = false;
      return;
    }
    autoFocusPendingRef.current = false;
    const target =
      (selectedPath && rowRefs.current.has(pathKey(selectedPath)) ? selectedPath : null) ??
      visibleNodes[0]?.path;
    if (!target) return;
    setActivePath(target);
    rowRefs.current.get(pathKey(target))?.focus();
  }, [focusToken, selectedPath, visibleNodes]);

  return {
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
    remapOrder,
    openSearchResult,
    handleSearchKeyDown,
    focusNode,
    focusSearchField,
  };
}
