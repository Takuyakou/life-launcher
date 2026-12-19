import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { springSnappy } from "../../motion";
import type {
  ClipCollection,
  ClipEdit,
  ClipImportResult,
  ClipItem,
  XArticleDraft,
  XPostDraft,
  ClipMedia,
} from "../../types";
import {
  cancelClipImport,
  clipAiCopyExists,
  copyClipsForAi,
  removeClipAiCopy,
  saveClipXArticle,
  saveClipXPostText,
  editClipCollection,
  fetchClipPage,
  importClip,
  openInstructionFolder,
  readLinkFile,
  revealClipPdf,
  saveClipArticle,
  saveClipVideos,
} from "../../tauri";
import { tip } from "../../tooltip/tooltip";
import { ConfirmDialog } from "../ConfirmDialog";
import { ContextMenu, ContextMenuItem } from "../ContextMenu";
import { ExitPresence } from "../ExitPresence";
import { ClipHeading } from "./ClipHeading";
import { UiIcon } from "../UiIcon";
import { EmptyHint } from "../EmptyState";
import { ClipCard } from "./ClipCard";
import { articleKey } from "./articleTranslation";
import { ClipTranslationDialog } from "./ClipTranslationDialog";
import { ClipLightbox } from "./ClipLightbox";
import { ClipRail } from "./ClipRail";
import { decodePage, readArticle } from "./readArticle";
import {
  BOOKMARKLET_COPIED,
  BOOKMARKLET_HELP,
  BOOKMARKLET_TITLE,
  repliesBookmarkletUrl,
} from "./repliesBookmarklet";
import {
  X_ARTICLE_BOOKMARKLET_HELP,
  X_ARTICLE_BOOKMARKLET_TITLE,
  parseXArticlePayload,
  parseXPostPayload,
  xArticleBookmarkletUrl,
} from "./xArticleBookmarklet";
import {
  CLIP_SORTS,
  buildReplyTree,
  clipLabel,
  clipRailLabel,
  formatStorage,
  clipScrollHost,
  clipToolbarHeight,
  countReplies,
  clipMarkdown,
  clipsMarkdown,
  extractLinks,
  filterClips,
  aiCopyDoneText,
  forgetAiCopy,
  formatMegabytes,
  idsWithReplies,
  recalledAiCopy,
  rememberAiCopy,
  anySavedVideo,
  isXPostLink,
  postText,
  readClipSort,
  savedVideos,
  sortClips,
  writeClipSort,
  type ClipSort,
} from "./clipUtils";
import { capturePointer } from "../../app/pointerCapture";

type ClipCollectionViewProps = {
  onRename:(name:string)=>Promise<void>;
  collection: ClipCollection;
  reducedMotion: boolean;
  /** v1.8.0 C5: a system dialog (the file picker) is open; the viewer must not hide on blur. */
  onNativeDialog?: (open: boolean) => void;
  onCollectionChange: (collection: ClipCollection) => void;
  onOpenUrl: (url: string) => void;
  onRemove: (id: string) => void;
  withImport: (path: string, run: () => Promise<ClipImportResult>) => Promise<ClipImportResult>;
  onFlushPendingRemovals?: () => Promise<void>;
  onStatus: (message: string, tone?: "neutral" | "error") => void;
};

type MenuState = { item: ClipItem; x: number; y: number; opener: HTMLElement };

/** v1.8.0 C6: 「AI に渡す形でコピー」, while the PDF is made and its result after. */
/** v1.8.0 G3: the copy for an AI a clip's menu can open or remove (it is there on disk). */
type AiCopyState = { id: string; file: string | null };

/** v1.8.0 C5: a bulk import, while it runs and its result after. */
type BulkState = {
  total: number;
  done: number;
  added: number;
  duplicates: number;
  failed: Array<{ url: string; reason: string }>;
  videos: Array<{ id: string; bytes: number; label: string; saved?: boolean }>;
  running: boolean;
  stopped: boolean;
};

const BULK_INTERVAL_MS = 1000;
/** v1.8.0 G2: what 「(動画も)」 is for. */
const VIDEO_COPY_TIP =
  "保存した動画のファイルも一緒にクリップボードに入れます。動画を受け取れる AI(Gemini など)向け。受け取れない AI には「AI に渡す形でコピー」を";
const LINK_FILE_MAX_BYTES = 2 * 1024 * 1024;

/** v1.8.0 C5: the links still to take, kept so a closed viewer can go on next time. */
function queueKey(path: string): string {
  return `life-launcher-clip-queue:${path.toLocaleLowerCase()}`;
}

function readQueue(path: string): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(queueKey(path)) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string").slice(0, 5000)
      : [];
  } catch {
    return [];
  }
}

function writeQueue(path: string, links: string[]) {
  try {
    if (links.length === 0) window.localStorage.removeItem(queueKey(path));
    else window.localStorage.setItem(queueKey(path), JSON.stringify(links));
  } catch {
    // Going on next time is a convenience only.
  }
}

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
type DropState = { id: string; position: "before" | "after" };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * v1.8.0 C2: the body of a clip collection in the instruction viewer: the top rows (kept at the top
 * while scrolling), the cards, their menu and the large photo view.
 */
export function ClipCollectionView({
  collection,
  onRename,
  reducedMotion,
  onNativeDialog,
  onCollectionChange,
  onOpenUrl,
  onRemove,
  withImport,
  onFlushPendingRemovals,
  onStatus,
}: ClipCollectionViewProps) {
  const [sort, setSort] = useState<ClipSort>(readClipSort);
  const [filter, setFilter] = useState<"all" | "favorites" | "articles">("all");
  const favoritesOnly = filter === "favorites";
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [translating, setTranslating] = useState<(MenuState & { article: boolean }) | null>(null);
  const [deletingTranslation, setDeletingTranslation] = useState<{item: ClipItem; article: boolean} | null>(null);
  const [originals, setOriginals] = useState<Set<string>>(() => new Set());
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(
    null,
  );
  // v1.8.0 G3 (利用者 2026-12-11): no result box for 「AI に渡す形でコピー」; the toast tells it and
  // the clip's menu opens or removes the copy.
  const [pdfRunning, setPdfRunning] = useState(false);
  const [aiCopy, setAiCopy] = useState<AiCopyState | null>(null);
  const [droppingVideo, setDroppingVideo] = useState<ClipItem | null>(null);
  // v1.8.1 X1: which bookmark's dialog is open (the replies', or the X article's).
  const [bookmarklet, setBookmarklet] = useState<"replies" | "article" | null>(null);
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(
    null,
  );
  const [removing, setRemoving] = useState<ClipItem | null>(null);
  const [lightbox, setLightbox] = useState<{ photos: ClipMedia[]; index: number } | null>(null);
  const [linkText, setLinkText] = useState("");
  const [importing, setImportingState] = useState(false);
  // v1.8.0 E1 (H-16): one import at a time, whichever way it came (the field, a paste, a drop, a
  // file, a bulk). The state draws the buttons; the ref is what a second start sees at once.
  const importingRef = useRef(false);
  const setImporting = (value: boolean) => {
    importingRef.current = value;
    setImportingState(value);
  };
  const busyElsewhere = () => {
    if (!importingRef.current) return false;
    onStatus("ほかの取り込みが終わってから、もう一度試してください", "error");
    return true;
  };
  // v1.8.0 E1 (H-16): leaving the collection stops a bulk import; what is left stays queued, so
  // opening the collection again asks to go on (as after closing the viewer).
  const unmountedRef = useRef(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [largeVideo, setLargeVideo] = useState<{ id: string; bytes: number } | null>(null);
  // The confirm dialog closes through onCancel after 「保存する」 too; this tells the two apart.
  const videosChosenRef = useRef(false);
  const [bulk, setBulk] = useState<BulkState | null>(null);
  const [bulkAsk, setBulkAsk] = useState<string[] | null>(null);
  const bulkStartRef = useRef(false);
  const [resumeAsk, setResumeAsk] = useState<string[] | null>(() => {
    const queued = readQueue(collection.path);
    return queued.length > 0 ? queued : null;
  });
  const resumeChosenRef = useRef(false);
  const stopBulkRef = useRef(false);
  const [dropActive, setDropActive] = useState(false);
  const [openReplies, setOpenReplies] = useState<Set<string>>(() => new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoImport = collection.autoImport;
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropState | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const items = collection.items;
  const articles = useMemo(
    () => items.filter((item) => item.kind === "article" || item.post?.xArticle),
    [items],
  );
  const favoriteCount = items.filter((item) => item.favorite).length;
  const searching = query.trim().length > 0;
  const visible = useMemo(
    () =>
      sortClips(
        filterClips(filter === "articles" ? articles : items, { favoritesOnly, query }),
        sort,
      ),
    [articles, favoritesOnly, filter, items, query, sort],
  );
  const canReorder = sort === "custom" && filter === "all" && !searching;
  // v1.8.0 C5: replies hang under their post, except while the list is narrowed.
  const nested = filter === "all" && !searching;
  const tree = useMemo(
    () =>
      nested ? buildReplyTree(visible) : { top: visible, replies: new Map<string, ClipItem[]>() },
    [nested, visible],
  );

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopBulkRef.current = true;
    };
  }, []);

  // Ctrl+F finds in the collection while it is open (the viewer has no other Ctrl+F).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (translating || deletingTranslation) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    // Capture: a handler below may stop the key before it reaches the window.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [translating, deletingTranslation]);

  const runEdit = async (edit: ClipEdit): Promise<boolean> => {
    try {
      if (edit.type === "move" && onFlushPendingRemovals) {
        await onFlushPendingRemovals();
      }
      onCollectionChange(await editClipCollection(collection.path, edit));
      return true;
    } catch (error) {
      onStatus(`クリップ集を保存できません: ${errorText(error)}`, "error");
      return false;
    }
  };

  /** v1.8.1 X6: what a clip's 「元の…」 link opens: an X article's clip opens the article. */
  const sourceWord = (id: string) =>
    collection.items.find((item) => item.id === id)?.post?.xArticle ? "記事" : "ポスト";

  /** Shows a clip: scrolls to it and lights it up for a moment. */
  const showCard = (id: string) => {
    setFlashId(id);
    window.setTimeout(() => setFlashId((current) => (current === id ? null : current)), 1400);
    window.requestAnimationFrame(() => {
      const element = listRef.current?.querySelector<HTMLElement>(
        `[data-clip-id="${CSS.escape(id)}"]`,
      );
      element?.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
    });
  };

  /** v1.8.0 G1: from the rail: the card's top just under the toolbar, lit for a moment. */
  const jumpToCard = (id: string) => {
    const list = listRef.current;
    const host = clipScrollHost(list);
    const card = list?.querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(id)}"]`);
    if (!host || !card) return;
    const top =
      card.getBoundingClientRect().top -
      host.getBoundingClientRect().top +
      host.scrollTop -
      clipToolbarHeight(list) -
      12;
    host.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? "auto" : "smooth" });
    setFlashId(id);
    window.setTimeout(() => setFlashId((current) => (current === id ? null : current)), 1400);
    card.focus({ preventScroll: true });
  };

  /** What an import did: the list, the message, and the question about large videos. */
  const applyImport = (result: ClipImportResult, retry: boolean) => {
    onCollectionChange(result.collection);
    switch (result.status) {
      case "added":
      case "updated":
        onStatus(retry ? "取り込み直しました" : "取り込みました");
        break;
      case "duplicate":
        onStatus("すでに保存しています");
        break;
      case "failed":
        onStatus(
          result.collection.items.find((item) => item.id === result.id)?.failure ??
            "取り込めませんでした",
          "error",
        );
        break;
      case "cancelled":
        onStatus("取り込みを止めました");
        return;
      case "unsupported":
        onStatus(result.message ?? "このリンクは取り込めません", "error");
        return;
    }
    if (result.id) {
      // A filter or search may hide the clip; show everything so it can be seen.
      setFilter("all");
      setQuery("");
      // A reply under a folded post: open the posts above it.
      const { replies } = buildReplyTree(result.collection.items);
      const parents = new Map<string, string>();
      for (const [parentId, children] of replies) {
        for (const child of children) parents.set(child.id, parentId);
      }
      const opened: string[] = [];
      for (let id = parents.get(result.id); id && opened.length < 20; id = parents.get(id)) {
        opened.push(id);
      }
      if (opened.length > 0) {
        setOpenReplies((current) => new Set([...current, ...opened]));
      }
      showCard(result.id);
    }
    if (result.id && result.skippedVideoBytes) {
      setLargeVideo({ id: result.id, bytes: result.skippedVideoBytes });
    }
  };

  /** v1.8.0 C4: a web article: Rust reads the page, the viewer reads the article out of it. */
  const importArticle = async (url: string, retry: boolean): Promise<ClipImportResult> => {
    const page = await fetchClipPage(collection.path, url, retry);
    if (page.status !== "fetched" || !page.page) {
      return {
        status: page.status === "fetched" ? "failed" : page.status,
        id: page.id,
        message: page.message,
        collection: page.collection,
      };
    }
    const source = page.page;
    const draft = (() => {
      try {
        return readArticle(decodePage(source), source.url);
      } catch {
        return null;
      }
    })();
    return saveClipArticle(collection.path, url, retry, draft);
  };

  const runImport = async (url: string, retry = false): Promise<ClipImportResult | null> => {
    if (busyElsewhere()) return null;
    setImporting(true);
    onStatus(retry ? "取り込み直しています…" : "取り込んでいます…");
    try {
      const result = await importOne(url, retry);
      applyImport(result, retry);
      return result;
    } catch (error) {
      onStatus(`取り込めません: ${errorText(error)}`, "error");
      return null;
    } finally {
      setImporting(false);
    }
  };

  /** v1.8.1 X1: an X article's whole text from the bookmark, into the clip of that article (its
      post is taken first when the collection does not have it). */
  const importXArticle = async (draft: XArticleDraft) => {
    if (busyElsewhere()) return;
    setImporting(true);
    onStatus("記事の本文を取り込んでいます…");
    try {
      const saveArticle = () => withImport(collection.path, () => saveClipXArticle(collection.path, draft));
      let result = await saveArticle();
      // v1.8.1 X4: an article's page under its writer is its post's link, too.
      const postLink =
        draft.postUrl && isXPostLink(draft.postUrl)
          ? draft.postUrl
          : isXPostLink(draft.url)
            ? draft.url
            : "";
      if (result.status === "notFound" && postLink) {
        const post = await importOne(postLink);
        onCollectionChange(post.collection);
        if (post.status === "added" || post.status === "duplicate" || post.status === "updated") {
          result = await saveArticle();
        }
      }
      onCollectionChange(result.collection);
      switch (result.status) {
        case "updated": {
          const body =
            result.collection.items.find((item) => item.id === result.id)?.post?.xArticle?.body ??
            [];
          const pictures = body.filter((block) => block.kind === "image").length;
          onStatus(
            `記事の本文を取り込みました(${body.length - pictures} 段落${pictures ? `・画像 ${pictures} 枚` : ""})`,
          );
          if (result.id) {
            setFilter("all");
            setQuery("");
            showCard(result.id);
          }
          return;
        }
        case "notFound":
          onStatus(
            "この記事のポストがクリップ集にありません。記事のポストのリンクを先に取り込んでから、もう一度貼ってください",
            "error",
          );
          return;
        case "cancelled":
          onStatus("取り込みを止めました");
          return;
        default:
          onStatus(result.message ?? "記事の本文を取り込めませんでした", "error");
      }
    } catch (error) {
      onStatus(`記事の本文を取り込めません: ${errorText(error)}`, "error");
    } finally {
      setImporting(false);
    }
  };

  /** v1.8.1 X2: a long post's whole text from the bookmark, into the clip of that post (the
      post is taken first when the collection does not have it). */
  const importXPostText = async (draft: XPostDraft) => {
    if (busyElsewhere()) return;
    setImporting(true);
    onStatus("ポストの全文を取り込んでいます…");
    try {
      const saveText = () => withImport(collection.path, () => saveClipXPostText(collection.path, draft));
      let result = await saveText();
      if (result.status === "notFound" && isXPostLink(draft.url)) {
        const post = await importOne(draft.url);
        onCollectionChange(post.collection);
        if (post.status === "added" || post.status === "duplicate" || post.status === "updated") {
          result = await saveText();
        }
      }
      onCollectionChange(result.collection);
      switch (result.status) {
        case "updated": {
          const post = result.collection.items.find((item) => item.id === result.id)?.post;
          const letters = post ? postText(post).length : 0;
          onStatus(`ポストの全文を取り込みました(${letters} 字)`);
          if (result.id) {
            setFilter("all");
            setQuery("");
            showCard(result.id);
          }
          return;
        }
        case "duplicate":
          onStatus(result.message ?? "このポストはもう全文を保存しています");
          return;
        case "notFound":
          onStatus("このポストを取り込めませんでした", "error");
          return;
        default:
          onStatus(result.message ?? "ポストの全文を取り込めませんでした", "error");
      }
    } catch (error) {
      onStatus(`ポストの全文を取り込めません: ${errorText(error)}`, "error");
    } finally {
      setImporting(false);
    }
  };

  /** v1.8.1 X1・X2: what the bookmark copied (an article, or a post's whole text); true if so. */
  const takeBookmarkText = (text: string): boolean => {
    const article = parseXArticlePayload(text);
    if (article) {
      void importXArticle(article);
      return true;
    }
    const post = parseXPostPayload(text);
    if (post) {
      void importXPostText(post);
      return true;
    }
    return false;
  };

  const importFromField = async () => {
    if (importing) return;
    if (takeBookmarkText(linkText)) {
      setLinkText("");
      return;
    }
    const links = extractLinks(linkText);
    const [first] = links;
    if (!first) {
      onStatus("リンクが見つかりません", "error");
      return;
    }
    if (links.length > 1) {
      setBulkAsk(links);
      setLinkText("");
      return;
    }
    const result = await runImport(first);
    if (result && result.status !== "cancelled" && result.status !== "unsupported") {
      setLinkText("");
    }
  };

  const saveLargeVideos = async () => {
    const target = largeVideo;
    if (!target) return true;
    if (busyElsewhere()) return true;
    videosChosenRef.current = true;
    setImporting(true);
    onStatus("動画を保存しています…");
    try {
      const result = await saveClipVideos(collection.path, target.id);
      onCollectionChange(result.collection);
      onStatus(
        result.status === "updated"
          ? "動画を保存しました"
          : result.status === "cancelled"
            ? "動画の保存を止めました"
            : (result.message ?? "動画を保存できませんでした"),
        result.status === "updated" || result.status === "cancelled" ? "neutral" : "error",
      );
    } catch (error) {
      onStatus(`動画を保存できません: ${errorText(error)}`, "error");
    } finally {
      setImporting(false);
    }
    return true;
  };

  const importOne = (url: string, retry = false) =>
    withImport(collection.path, () =>
      isXPostLink(url) ? importClip(collection.path, url, { replace: retry }) : importArticle(url, retry),
    );

  const runBulk = async (links: string[]) => {
    if (busyElsewhere()) return;
    stopBulkRef.current = false;
    setImporting(true);
    writeQueue(collection.path, links);
    const state: BulkState = {
      total: links.length,
      done: 0,
      added: 0,
      duplicates: 0,
      failed: [],
      videos: [],
      running: true,
      stopped: false,
    };
    setBulk({ ...state });
    onStatus(`${links.length} 件を取り込んでいます…`);
    for (let index = 0; index < links.length; index += 1) {
      if (stopBulkRef.current) break;
      if (index > 0) await wait(BULK_INTERVAL_MS);
      if (stopBulkRef.current) break;
      const url = links[index] ?? "";
      try {
        const result = await importOne(url);
        onCollectionChange(result.collection);
        if (result.status === "cancelled") break;
        if (result.status === "added" || result.status === "updated") state.added += 1;
        else if (result.status === "duplicate") state.duplicates += 1;
        else {
          state.failed.push({
            url,
            reason:
              result.collection.items.find((item) => item.id === result.id)?.failure ??
              result.message ??
              "取り込めませんでした",
          });
        }
        if (result.id && result.skippedVideoBytes) {
          const item = result.collection.items.find((entry) => entry.id === result.id);
          state.videos.push({
            id: result.id,
            bytes: result.skippedVideoBytes,
            label: item ? clipLabel(item) : url,
          });
        }
      } catch (error) {
        state.failed.push({ url, reason: errorText(error) });
      }
      state.done = index + 1;
      writeQueue(collection.path, links.slice(index + 1));
      setBulk({ ...state, failed: [...state.failed], videos: [...state.videos] });
    }
    // Left while it ran: the rest stays queued for the next time, and nothing here is drawn.
    if (unmountedRef.current) return;
    state.stopped = state.done < state.total;
    state.running = false;
    writeQueue(collection.path, []);
    setBulk({ ...state, failed: [...state.failed], videos: [...state.videos] });
    setImporting(false);
    onStatus(
      state.stopped
        ? `取り込みを止めました(${state.done} / ${state.total} 件)`
        : `${state.total} 件の取り込みが終わりました`,
    );
  };

  const stopImport = () => {
    stopBulkRef.current = true;
    void cancelClipImport();
  };

  /** Links found in a file, a drop or the bookmarklet: one is taken at once, more are asked. */
  const takeLinks = async (text: string) => {
    if (takeBookmarkText(text)) return;
    const links = extractLinks(text);
    if (links.length === 0) {
      onStatus("リンクが見つかりません", "error");
      return;
    }
    if (links.length === 1 && links[0]) {
      await runImport(links[0]);
      return;
    }
    setBulkAsk(links);
  };

  const readLinkFileFromPicker = async (file: File) => {
    if (file.size > LINK_FILE_MAX_BYTES) {
      onStatus("ファイルが大きすぎます(2MB まで)", "error");
      return;
    }
    try {
      await takeLinks(await file.text());
    } catch (error) {
      onStatus(`ファイルを読めません: ${errorText(error)}`, "error");
    }
  };

  const saveBulkVideo = async (id: string) => {
    if (busyElsewhere()) return;
    setImporting(true);
    try {
      const result = await saveClipVideos(collection.path, id);
      onCollectionChange(result.collection);
      if (result.status === "updated") {
        setBulk((current) =>
          current
            ? {
                ...current,
                videos: current.videos.map((entry) =>
                  entry.id === id ? { ...entry, saved: true } : entry,
                ),
              }
            : current,
        );
        onStatus("動画を保存しました");
      } else {
        onStatus(result.message ?? "動画を保存できませんでした", "error");
      }
    } catch (error) {
      onStatus(`動画を保存できません: ${errorText(error)}`, "error");
    } finally {
      setImporting(false);
    }
  };

  // v1.8.0 C5: files dropped on the viewer are read for links (Tauri gives the paths).
  const takeLinksRef = useRef(takeLinks);
  takeLinksRef.current = takeLinks;
  const dropFiles = useCallback(
    async (paths: string[]) => {
      const texts: string[] = [];
      for (const path of paths.slice(0, 20)) {
        try {
          texts.push(await readLinkFile(path));
        } catch (error) {
          onStatus(`ファイルを読めません: ${errorText(error)}`, "error");
          return;
        }
      }
      await takeLinksRef.current(texts.join("\n"));
    },
    [onStatus],
  );
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") setDropActive(true);
        else if (payload.type === "leave") setDropActive(false);
        else if (payload.type === "drop") {
          setDropActive(false);
          if (payload.paths.length > 0) void dropFiles(payload.paths);
        }
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [dropFiles]);

  // The file picker is a system dialog: when it closes without a file, the input says
  // 「cancel」 (React has no prop for it).
  useEffect(() => {
    const input = fileInputRef.current;
    if (!input) return;
    const closed = () => onNativeDialog?.(false);
    input.addEventListener("cancel", closed);
    return () => input.removeEventListener("cancel", closed);
  }, [onNativeDialog]);

  const focusCard = (id: string) => {
    window.requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(id)}"]`)?.focus();
    });
  };

  const moveBy = async (item: ClipItem, delta: -1 | 1) => {
    if (!canReorder || !tree.top.some((entry) => entry.id === item.id)) {
      onStatus("並べ替えは「自分の並び」で、絞り込んでいない時だけできます");
      return;
    }
    const index = items.findIndex((entry) => entry.id === item.id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= items.length) return;
    if (await runEdit({ type: "move", id: item.id, toIndex: target })) focusCard(item.id);
  };

  const copy = async (text: string, done: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard API is not available");
      await navigator.clipboard.writeText(text);
      onStatus(done);
    } catch (error) {
      onStatus(`コピーできません: ${errorText(error)}`, "error");
    }
  };

  /** v1.8.0 C6: the clips as PDFs on the clipboard, to paste into an AI chat. v1.8.0 G2 (利用者
      2026-12-11): each clip's replies in the collection go in under it, and 「(動画も)」 puts the
      saved videos on the clipboard too, for an AI that takes videos. */
  const copyForAi = async (ids: string[], withVideos = false) => {
    if (ids.length === 0 || pdfRunning) return;
    const all = idsWithReplies(items, ids);
    const replies = all.length - new Set(ids).size;
    setPdfRunning(true);
    onStatus(withVideos ? "PDF と動画を用意しています…" : "PDF を作っています…");
    try {
      const result = await copyClipsForAi(collection.path, all, withVideos);
      // v1.8.0 G3: each clip in this copy can open or remove it from its menu afterwards.
      if (result.files[0]) rememberAiCopy(collection.path, all, result.files[0]);
      if (result.onClipboard) {
        onStatus(aiCopyDoneText(result, replies));
      } else {
        if (result.files[0]) void revealPdf(result.files[0]);
        onStatus(
          "クリップボードに入れられなかったので、PDF の場所を開きました。チャット欄へドラッグしてください",
          "error",
        );
      }
    } catch (error) {
      onStatus(`PDF を作れません: ${errorText(error)}`, "error");
    } finally {
      setPdfRunning(false);
    }
  };

  /** v1.8.0 G3: whether the clip's last copy for an AI is still there (its menu asks). */
  useEffect(() => {
    if (!menu) return;
    const id = menu.item.id;
    const file = recalledAiCopy(collection.path, id);
    setAiCopy({ id, file: null });
    if (!file) return;
    let current = true;
    void clipAiCopyExists(file)
      .then((exists) => {
        if (current && exists) setAiCopy({ id, file });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [collection.path, menu]);

  const removeAiCopy = async (file: string) => {
    try {
      await removeClipAiCopy(file);
      forgetAiCopy(file);
      onStatus("AI に渡す形のコピーを消しました");
    } catch (error) {
      onStatus(`コピーを消せません: ${errorText(error)}`, "error");
    }
  };

  const revealPdf = async (file: string) => {
    try {
      await revealClipPdf(file);
    } catch (error) {
      onStatus(errorText(error), "error");
    }
  };

  const openFolder = async () => {
    try {
      await openInstructionFolder(collection.path);
    } catch (error) {
      onStatus(errorText(error), "error");
    }
  };

  // v1.8.0 G1: dragging a card by its handle, with the pointer (see ClipCard). The card under the
  // pointer and its half (before / after) are the drop place; near the list's edges it scrolls.
  const reorderRef = useRef<{
    id: string;
    pointerId: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const reorderScrollRef = useRef(0);
  const stopReorderScroll = () => {
    if (reorderScrollRef.current) window.cancelAnimationFrame(reorderScrollRef.current);
    reorderScrollRef.current = 0;
  };
  const resetReorder = () => {
    reorderRef.current = null;
    stopReorderScroll();
    setDragId(null);
    setDrop(null);
  };
  const dropPlaceAt = (x: number, y: number, sourceId: string): DropState | null => {
    const target = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>('[data-clip-id][data-clip-depth="0"]');
    const id = target?.dataset.clipId;
    if (!target || !id || id === sourceId) return null;
    const rect = target.getBoundingClientRect();
    return { id, position: y < rect.top + rect.height / 2 ? "before" : "after" };
  };
  const followReorderScroll = (y: number) => {
    stopReorderScroll();
    const host = clipScrollHost(listRef.current);
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const top = rect.top + clipToolbarHeight(listRef.current);
    const edge = 56;
    const speed = y < top + edge ? -14 : y > rect.bottom - edge ? 14 : 0;
    if (!speed) return;
    const step = () => {
      host.scrollTop += speed;
      reorderScrollRef.current = window.requestAnimationFrame(step);
    };
    reorderScrollRef.current = window.requestAnimationFrame(step);
  };
  const onReorderPointer = (item: ClipItem, event: ReactPointerEvent<HTMLElement>) => {
    const state = reorderRef.current;
    if (event.type === "pointerdown") {
      if (!canReorder || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      capturePointer(event.currentTarget, event.pointerId);
      reorderRef.current = {
        id: item.id,
        pointerId: event.pointerId,
        startY: event.clientY,
        moved: false,
      };
      return;
    }
    if (!state || state.pointerId !== event.pointerId) return;
    if (event.type === "pointermove") {
      if (!state.moved && Math.abs(event.clientY - state.startY) < 4) return;
      if (!state.moved) {
        state.moved = true;
        setDragId(state.id);
      }
      const place = dropPlaceAt(event.clientX, event.clientY, state.id);
      setDrop((current) =>
        place && current?.id === place.id && current.position === place.position ? current : place,
      );
      followReorderScroll(event.clientY);
      return;
    }
    if (event.type === "pointerup" && state.moved) {
      const place = dropPlaceAt(event.clientX, event.clientY, state.id) ?? drop;
      const sourceId = state.id;
      resetReorder();
      if (!place) return;
      const from = items.findIndex((entry) => entry.id === sourceId);
      const at = items.findIndex((entry) => entry.id === place.id);
      if (from < 0 || at < 0) return;
      let to = place.position === "before" ? at : at + 1;
      if (from < to) to -= 1;
      if (to !== from)
        void runEdit({ type: "move", id: sourceId, toIndex: to }).then(() => focusCard(sourceId));
      return;
    }
    // pointerup without a move, pointercancel, lostpointercapture: nothing moves.
    resetReorder();
  };

  useEffect(() => stopReorderScroll, []);

  const showOriginal = (id: string, original: boolean) => {
    setOriginals((current) => {
      const next = new Set(current);
      if (original) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const saveTranslation = async (
    target: { item: ClipItem; article: boolean },
    value: string | null,
    title = "",
  ) => {
    const { item } = target;
    const article = target.article ? item.post?.xArticle : undefined;
    if (target.article && !article) return false;
    const saved = await runEdit(article ? {
      type: "articleTranslation",
      id: item.id,
      url: article.url,
      bodySavedAt: article.bodySavedAt ?? null,
      expected: article.translation ?? null,
      value: value === null ? null : { title, text: value },
    } : {
      type: "translation",
      id: item.id,
      value,
      expected: item.post?.translation ?? null,
    });
    if (saved) showOriginal(article ? articleKey(item.id) : item.id, false);
    return saved;
  };

  const renderCard = (item: ClipItem, depth: number): JSX.Element => {
    const children = tree.replies.get(item.id) ?? [];
    const open = openReplies.has(item.id);
    return (
      <ClipCard
        collectionPath={collection.path}
        depth={depth}
        dragging={dragId === item.id}
        dropMarker={drop?.id === item.id && dragId !== item.id ? drop.position : null}
        flash={flashId === item.id}
        item={item}
        key={item.id}
        showArticleOriginal={originals.has(articleKey(item.id))}
        onToggleArticleTranslation={() => showOriginal(articleKey(item.id), !originals.has(articleKey(item.id)))}
        showOriginal={originals.has(item.id)}
        onToggleTranslation={() => showOriginal(item.id, !originals.has(item.id))}
        onMoveByKey={(target, delta) => void moveBy(target, delta)}
        onOpenMenu={(target, x, y, opener) => setMenu({ item: target, x, y, opener })}
        onOpenPhotos={(photos, index) => setLightbox({ photos, index })}
        onShowArticleBookmarklet={() => setBookmarklet("article")}
        onOpenUrl={onOpenUrl}
        onToggleFavorite={(target) =>
          void runEdit({ type: "favorite", id: target.id, value: !target.favorite })
        }
        onToggleReplies={() =>
          setOpenReplies((current) => {
            const next = new Set(current);
            if (next.has(item.id)) next.delete(item.id);
            else next.add(item.id);
            return next;
          })
        }
        onReorderPointer={onReorderPointer}
        reducedMotion={reducedMotion}
        reorderable={canReorder && depth === 0}
        replyCount={children.length > 0 ? countReplies(item.id, tree.replies) : 0}
        repliesOpen={open}
      >
        {open && depth < 8 ? children.map((child) => renderCard(child, depth + 1)) : null}
      </ClipCard>
    );
  };

  const menuItem = menu?.item;
  const hasPostText = !!(menuItem?.post && (menuItem.post.translation || postText(menuItem.post).trim()));
  const hasArticle = !!menuItem?.post?.xArticle;
  const menuIndex = menuItem ? items.findIndex((entry) => entry.id === menuItem.id) : -1;
  const sortLabel = CLIP_SORTS.find((entry) => entry.id === sort)?.label ?? "自分の並び";

  return (
    <div
      className={`clipCollection${dropActive ? " clipCollection--drop" : ""}`}
      data-clip-count={items.length}
    >
      <div className="clipToolbar">
        <div className="guideClipTitle">
          <ClipHeading name={collection.name.replace(/\.clips$/i,"")} disabled={importing} onRename={onRename}/>
          <span>クリップ集</span>
          <small>
            {items.length} 件 ・ {formatStorage(collection.mediaBytes)}
          </small>
        </div>
        <form
          className="clipToolbarRow clipImportRow"
          onSubmit={(event) => {
            event.preventDefault();
            void importFromField();
          }}
        >
          {/* A text area of one line: pasted lines keep their breaks; Enter takes the links. */}
          <textarea
            aria-label="ポストや記事のリンク"
            autoComplete="off"
            className="clipLinkField"
            disabled={importing}
            onChange={(event) => setLinkText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void importFromField();
              }
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text");
              // v1.8.1 X1: what the bookmark of an X article copied is taken at once (with 「自動」
              // off too: it is not a link to look at first).
              if (takeBookmarkText(pasted)) {
                event.preventDefault();
                setLinkText("");
                return;
              }
              // 「自動」: a paste is taken at once (typing is not). No link: the text stays.
              if (!autoImport) return;
              const links = extractLinks(pasted);
              if (links.length === 0) {
                onStatus("リンクが見つかりません", "error");
                return;
              }
              event.preventDefault();
              setLinkText("");
              void takeLinks(pasted);
            }}
            placeholder={
              autoImport ? "リンクを貼るとすぐ取り込みます" : "ポストや記事のリンクを貼る"
            }
            rows={1}
            spellCheck={false}
            value={linkText}
          />
          {importing ? (
            <button className="clipImportButton" onClick={stopImport} type="button">
              <UiIcon name="stop" size={16} />
              <span className="clipButtonLabel">止める</span>
            </button>
          ) : (
            <button
              aria-disabled={linkText.trim() === "" || undefined}
              aria-label="取り込む"
              className={`clipImportButton${linkText.trim() === "" ? " clipImportButton--empty" : ""}`}
              {...tip(linkText.trim() === "" ? "リンクを貼ってください" : "取り込む")}
              type="submit"
            >
              <UiIcon name="download" size={16} />
              <span className="clipButtonLabel">取り込む</span>
            </button>
          )}
          <button
            aria-label="ファイルから取り込む"
            className="clipImportButton clipImportButton--icon"
            disabled={importing}
            onClick={() => {
              onNativeDialog?.(true);
              fileInputRef.current?.click();
            }}
            {...tip("ファイルから取り込む")}
            type="button"
          >
            <UiIcon name="fileUpload" size={16} />
          </button>
          <button
            aria-label="自動"
            aria-pressed={autoImport}
            className="clipImportButton clipAutoButton"
            onClick={() => void runEdit({ type: "autoImport", value: !autoImport })}
            {...tip(
              autoImport
                ? "自動取り込み: オン(リンクを貼るとすぐ取り込みます)"
                : "自動取り込み: オフ(押すと、貼るとすぐ取り込みます)",
            )}
            type="button"
          >
            <UiIcon name="bolt" size={16} />
            <span className="clipButtonLabel">自動</span>
          </button>
          <input
            accept=".txt,.text,.md,.csv,.tsv,.html,.htm,.json,.url,.log,text/*"
            aria-hidden="true"
            className="clipFileInput"
            onChange={(event) => {
              onNativeDialog?.(false);
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void readLinkFileFromPicker(file);
            }}
            ref={fileInputRef}
            tabIndex={-1}
            type="file"
          />
        </form>
        {bulk ? (
          <div className="clipBulk" role="status">
            {bulk.running ? (
              <>
                <span>
                  取り込んでいます {bulk.done} / {bulk.total}
                </span>
                <span className="clipBulkBar">
                  <span style={{ width: `${(bulk.done * 100) / Math.max(1, bulk.total)}%` }} />
                </span>
              </>
            ) : (
              <div className="clipBulkResult">
                <div className="clipBulkSummary">
                  <span>
                    {bulk.stopped ? "止めました" : "終わりました"}:{bulk.added} 件を取り込みました
                    {bulk.duplicates > 0 ? ` ・すでに保存 ${bulk.duplicates} 件` : ""}
                    {bulk.failed.length > 0
                      ? ` ・取り込めなかったリンク ${bulk.failed.length} 件`
                      : ""}
                  </span>
                  <button
                    aria-label="結果を閉じる"
                    className="clipBulkClose"
                    onClick={() => setBulk(null)}
                    type="button"
                  >
                    <UiIcon name="close" size={16} />
                  </button>
                </div>
                {bulk.failed.length > 0 ? (
                  <div className="clipBulkList">
                    <strong>取り込めなかったリンク</strong>
                    <ul>
                      {bulk.failed.map((entry, index) => (
                        <li key={`${entry.url}-${index}`}>
                          <span className="clipBulkUrl">{entry.url}</span>
                          <span className="clipBulkReason">{entry.reason}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      className="clipBulkAction"
                      disabled={importing}
                      onClick={() => {
                        const again = bulk.failed.map((entry) => entry.url);
                        setBulk(null);
                        void runBulk(again);
                      }}
                      type="button"
                    >
                      もう一度試す
                    </button>
                  </div>
                ) : null}
                {bulk.videos.length > 0 ? (
                  <div className="clipBulkList">
                    <strong>動画を保存しなかったポスト</strong>
                    <ul>
                      {bulk.videos.map((entry) => (
                        <li key={entry.id}>
                          <span className="clipBulkUrl">
                            {entry.label}({formatMegabytes(entry.bytes)})
                          </span>
                          {entry.saved ? (
                            <span className="clipBulkReason">保存しました</span>
                          ) : (
                            <button
                              className="clipBulkAction"
                              disabled={importing}
                              onClick={() => void saveBulkVideo(entry.id)}
                              type="button"
                            >
                              保存する
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
        <div className="clipToolbarRow">
          {/* v1.8.0 G1: the app's own switch (the sliding face of the records' 期間), not chips. */}
          <div aria-label="表示する範囲" className="segmentRow clipFilter" role="group">
            {(
              [
                ["all", "すべて", items.length],
                ["favorites", "お気に入り", favoriteCount],
                ["articles", "記事", articles.length],
              ] as const
            ).map(([scope, label, count]) => (
              <button
                aria-label={`${label} ${count}`}
                aria-pressed={filter === scope}
                className={`segmentButton clipFilterButton${
                  filter === scope ? " segmentButton--active" : ""
                }${scope === "favorites" ? " clipFilterButton--favorite" : ""}`}
                key={label}
                onClick={() => setFilter(scope)}
                type="button"
              >
                {filter === scope && (
                  <motion.span
                    aria-hidden="true"
                    className="segmentFace"
                    layoutId="clip-filter-face"
                    transition={reducedMotion ? { duration: 0 } : springSnappy}
                  />
                )}
                <span className="segmentLabel clipFilterLabel">
                  {scope === "favorites" ? <UiIcon name="heart" size={12} /> : null}
                  {label} <span className="clipFilterCount">{count}</span>
                </span>
              </button>
            ))}
          </div>
          <label className={`clipSearch${searching ? " clipSearch--active" : ""}`}>
            <UiIcon name="search" size={16} />
            <input
              aria-label="クリップ集の中を検索"
              autoComplete="off"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  if (query) setQuery("");
                  else event.currentTarget.blur();
                }
              }}
              placeholder="クリップ集の中を検索"
              ref={searchRef}
              spellCheck={false}
              type="search"
              value={query}
            />
            {searching ? (
              <span className="clipSearchCount" role="status">
                {visible.length} 件
              </span>
            ) : null}
          </label>
          <button
            aria-haspopup="menu"
            aria-label={`並び: ${sortLabel}`}
            className="clipSortButton"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setSortMenu({ x: rect.right - 200, y: rect.bottom + 4, opener: event.currentTarget });
            }}
            type="button"
          >
            {sortLabel}
            <UiIcon name="chevronDown" size={16} />
          </button>
          <button
            aria-haspopup="menu"
            aria-label="クリップ集の操作"
            className="clipSortButton clipMoreButton"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setMoreMenu({ x: rect.right - 300, y: rect.bottom + 4, opener: event.currentTarget });
            }}
            {...tip("クリップ集の操作")}
            type="button"
          >
            <UiIcon name="more" size={16} />
          </button>
        </div>
      </div>

      <div className="clipList" ref={listRef}>
        {items.length === 0 ? (
          <div className="instructionEmptyState">
            <EmptyHint icon="clips" heading="気になる記事を手元に"
              detail="Xのポストや記事のリンクを取り込むと、ここに並びます。" />
          </div>
        ) : visible.length === 0 ? (
          <div className="instructionEmptyState">
            <EmptyHint
              icon={searching ? "search" : filter === "articles" ? "fileText" : "heart"}
              heading={searching ? "一致する項目がありません"
                : filter === "articles" ? "記事はまだありません" : "お気に入りはまだありません"}
              detail={searching ? "検索語を変えるか、Escで検索を解除できます。"
                : filter === "articles" ? "記事のリンクを取り込むとここに集まります。"
                : "カードの ♥ を押すと、ここに集まります。"}
            />
          </div>
        ) : (
          tree.top.map((item) => renderCard(item, 0))
        )}
      </div>
      {tree.top.length > 0 && (
        <nav className="guideClipNav app-scrollbar" aria-label="このクリップ集">
          <strong>このクリップ集</strong>
          {tree.top.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => jumpToCard(item.id)}
              {...tip(clipRailLabel(item, originals))}
            >
              {clipRailLabel(item, originals)}
            </button>
          ))}
        </nav>
      )}
      {visible.length > 0 ? (
        <ClipRail items={tree.top} listRef={listRef} onJump={jumpToCard} />
      ) : null}

      <AnimatePresence initial={false}>
        {menu && menuItem ? (
          <ExitPresence key={`clip-menu-${menuItem.id}`}>
            {(_exiting, exitProps) => (
              <ContextMenu
                ariaLabel={`${clipLabel(menuItem)}の操作`}
                exitProps={exitProps}
                onClose={() => setMenu(null)}
                opener={menu.opener}
                x={menu.x}
                y={menu.y}
              >
                <ContextMenuItem
                  onClick={() => {
                    setMenu(null);
                    void copy(menuItem.url, "リンクをコピーしました");
                  }}
                >
                  {menuItem.kind === "post"
                    ? "元のポストのリンクをコピー"
                    : menuItem.kind === "article"
                      ? "元の記事のリンクをコピー"
                      : "リンクをコピー"}
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() => {
                    setMenu(null);
                    void copy(clipMarkdown(menuItem, originals), "テキストをコピーしました(Markdown)");
                  }}
                >
                  テキストだけコピー
                </ContextMenuItem>
                {menuItem.kind === "post" && menuItem.post?.xArticle && (
                  <ContextMenuItem onClick={() => {
                    setTranslating({ ...menu, article: true });
                    setMenu(null);
                  }}>
                    {hasPostText ? "記事の" : ""}{menuItem.post.xArticle.translation ? "翻訳を編集" : "翻訳を入力"}
                  </ContextMenuItem>
                )}
                {menuItem.post?.xArticle?.translation && (
                  <ContextMenuItem className="contextMenuDanger" onClick={() => {
                    setDeletingTranslation({ item: menuItem, article: true });
                    setMenu(null);
                  }}>
                    {hasPostText ? "記事の" : ""}翻訳を削除
                  </ContextMenuItem>
                )}
                {menuItem.kind === "post" && menuItem.post && hasPostText ? (
                  <ContextMenuItem
                    onClick={() => {
                      setTranslating({ ...menu, article: false });
                      setMenu(null);
                    }}
                  >
                    {hasArticle ? "ポストの" : ""}{menuItem.post.translation ? "翻訳を編集" : "翻訳を入力"}
                  </ContextMenuItem>
                ) : null}
                {menuItem.post?.translation ? (
                  <ContextMenuItem
                    className="contextMenuDanger"
                    onClick={() => {
                      setDeletingTranslation({ item: menuItem, article: false });
                      setMenu(null);
                    }}
                  >
                    {hasArticle ? "ポストの" : ""}翻訳を削除
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  disabled={pdfRunning}
                  onClick={() => {
                    setMenu(null);
                    void copyForAi([menuItem.id]);
                  }}
                >
                  AI に渡す形でコピー
                </ContextMenuItem>
                {anySavedVideo(
                  idsWithReplies(items, [menuItem.id]).flatMap(
                    (id) => items.find((entry) => entry.id === id) ?? [],
                  ),
                ) ? (
                  <ContextMenuItem
                    disabled={pdfRunning}
                    onClick={() => {
                      setMenu(null);
                      void copyForAi([menuItem.id], true);
                    }}
                    {...tip(VIDEO_COPY_TIP)}
                  >
                    AI に渡す形でコピー(動画も)
                  </ContextMenuItem>
                ) : null}
                {/* v1.8.0 G3: the copy for an AI, when this clip has one on disk. */}
                <ContextMenuItem
                  disabled={aiCopy?.id !== menuItem.id || !aiCopy.file}
                  onClick={() => {
                    setMenu(null);
                    if (aiCopy?.file) void revealPdf(aiCopy.file);
                  }}
                >
                  コピー先を開く
                </ContextMenuItem>
                <ContextMenuItem
                  className="contextMenuDanger"
                  disabled={aiCopy?.id !== menuItem.id || !aiCopy.file}
                  onClick={() => {
                    setMenu(null);
                    if (aiCopy?.file) void removeAiCopy(aiCopy.file);
                  }}
                  {...tip("一時フォルダの PDF と動画を消します。クリップ集のポストは消えません")}
                >
                  AI に渡す形でコピーした物を消す
                </ContextMenuItem>
                <ContextMenuItem
                  className="contextMenuSeparatorBefore"
                  onClick={() => {
                    setMenu(null);
                    onOpenUrl(menuItem.url);
                  }}
                >
                  {menuItem.kind === "post"
                    ? "元のポストを開く"
                    : menuItem.kind === "article"
                      ? "元の記事を開く"
                      : "元のリンクを開く"}
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() => {
                    setMenu(null);
                    void openFolder();
                  }}
                >
                  保存した場所を開く
                </ContextMenuItem>
                <ContextMenuItem
                  className="contextMenuSeparatorBefore"
                  onClick={() => {
                    setMenu(null);
                    void runEdit({ type: "favorite", id: menuItem.id, value: !menuItem.favorite });
                  }}
                >
                  {menuItem.favorite ? "お気に入りから外す" : "お気に入りにする"}
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={!canReorder || menuIndex <= 0}
                  onClick={() => {
                    setMenu(null);
                    void moveBy(menuItem, -1);
                  }}
                  shortcut="Alt+↑"
                >
                  上へ移動
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={!canReorder || menuIndex < 0 || menuIndex >= items.length - 1}
                  onClick={() => {
                    setMenu(null);
                    void moveBy(menuItem, 1);
                  }}
                  shortcut="Alt+↓"
                >
                  下へ移動
                </ContextMenuItem>
                <ContextMenuItem
                  className="contextMenuSeparatorBefore"
                  disabled={importing}
                  onClick={() => {
                    setMenu(null);
                    void runImport(menuItem.url, true);
                  }}
                >
                  もう一度取り込む
                </ContextMenuItem>
                {savedVideos(menuItem).count > 0 ? (
                  <ContextMenuItem
                    onClick={() => {
                      setMenu(null);
                      setDroppingVideo(menuItem);
                    }}
                  >
                    動画を消して静止画だけ残す
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  className="contextMenuDanger"
                  onClick={() => {
                    setMenu(null);
                    setRemoving(menuItem);
                  }}
                >
                  このクリップ集から消す
                </ContextMenuItem>
              </ContextMenu>
            )}
          </ExitPresence>
        ) : null}
        {moreMenu ? (
          <ExitPresence key="clip-more-menu">
            {(_exiting, exitProps) => (
              <ContextMenu
                ariaLabel="クリップ集の操作"
                className="contextMenu clipMoreMenu"
                exitProps={exitProps}
                onClose={() => setMoreMenu(null)}
                opener={moreMenu.opener}
                x={moreMenu.x}
                y={moreMenu.y}
              >
                <ContextMenuItem
                  disabled={visible.length === 0 || pdfRunning}
                  onClick={() => {
                    setMoreMenu(null);
                    void copyForAi(visible.map((item) => item.id));
                  }}
                >
                  表示中の {visible.length} 件を AI に渡す形でコピー
                </ContextMenuItem>
                {anySavedVideo(
                  idsWithReplies(
                    items,
                    visible.map((item) => item.id),
                  ).flatMap((id) => items.find((entry) => entry.id === id) ?? []),
                ) ? (
                  <ContextMenuItem
                    disabled={visible.length === 0 || pdfRunning}
                    onClick={() => {
                      setMoreMenu(null);
                      void copyForAi(
                        visible.map((item) => item.id),
                        true,
                      );
                    }}
                    {...tip(VIDEO_COPY_TIP)}
                  >
                    表示中の {visible.length} 件を AI に渡す形でコピー(動画も)
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  disabled={visible.length === 0}
                  onClick={() => {
                    setMoreMenu(null);
                    void copy(
                      clipsMarkdown(visible, originals),
                      `${visible.length} 件のテキストをコピーしました(Markdown)`,
                    );
                  }}
                >
                  表示中の {visible.length} 件のテキストだけコピー
                </ContextMenuItem>
                <ContextMenuItem
                  className="contextMenuSeparatorBefore"
                  onClick={() => {
                    setMoreMenu(null);
                    void openFolder();
                  }}
                >
                  保存した場所を開く
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() => {
                    setMoreMenu(null);
                    setBookmarklet("replies");
                  }}
                >
                  {BOOKMARKLET_TITLE}
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() => {
                    setMoreMenu(null);
                    setBookmarklet("article");
                  }}
                >
                  {X_ARTICLE_BOOKMARKLET_TITLE}
                </ContextMenuItem>
              </ContextMenu>
            )}
          </ExitPresence>
        ) : null}
        {sortMenu ? (
          <ExitPresence key="clip-sort-menu">
            {(_exiting, exitProps) => (
              <ContextMenu
                ariaLabel="並び"
                exitProps={exitProps}
                onClose={() => setSortMenu(null)}
                opener={sortMenu.opener}
                x={sortMenu.x}
                y={sortMenu.y}
              >
                {CLIP_SORTS.map((entry) => (
                  <ContextMenuItem
                    aria-current={entry.id === sort ? "true" : undefined}
                    key={entry.id}
                    onClick={() => {
                      setSortMenu(null);
                      setSort(entry.id);
                      writeClipSort(entry.id);
                    }}
                  >
                    {entry.label}
                    {entry.id === sort ? (
                      <UiIcon className="clipSortCheck" name="check" size={16} />
                    ) : null}
                  </ContextMenuItem>
                ))}
              </ContextMenu>
            )}
          </ExitPresence>
        ) : null}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {translating?.item.post ? (
          <ExitPresence key="clip-translation">
            {(_, exitProps) => (
              <ClipTranslationDialog
                exitProps={exitProps}
                post={translating.item.post!}
                collectionPath={collection.path}
                opener={translating.opener}
                onCancel={() => setTranslating(null)}
                article={translating.article ? translating.item.post!.xArticle : undefined}
                onSave={(text, title) => saveTranslation(translating, text, title)}
              />
            )}
          </ExitPresence>
        ) : null}
      </AnimatePresence>
      <ConfirmDialog
        title={deletingTranslation?.article ? "記事の翻訳を削除しますか？" : "翻訳を削除しますか？"}
        message="入力した訳文だけを削除します。原文や画像、動画は残ります。"
        confirmLabel="削除"
        tone="danger"
        open={Boolean(deletingTranslation)}
        onCancel={() => setDeletingTranslation(null)}
        onConfirm={() => deletingTranslation ? saveTranslation(deletingTranslation, null) : false}
      />
      <ConfirmDialog
        confirmLabel="消す"
        message="保存した画像と動画は、ごみ箱へ移します。"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const target = removing;
          if (!target) return true;
          onRemove(target.id);
          setRemoving(null);
          return true;
        }}
        open={Boolean(removing)}
        subject={removing ? clipLabel(removing) : undefined}
        title="このクリップをクリップ集から消しますか？"
        tone="danger"
      />

      <ConfirmDialog
        confirmLabel="動画を消す"
        message={
          droppingVideo
            ? `動画ファイル(${formatMegabytes(savedVideos(droppingVideo).bytes)})をごみ箱へ移し、静止画と元の${sourceWord(droppingVideo.id)}へのリンクを残します。あとで「もう一度取り込む」で取り直せます。`
            : ""
        }
        onCancel={() => setDroppingVideo(null)}
        onConfirm={async () => {
          const target = droppingVideo;
          if (!target) return true;
          const done = await runEdit({ type: "dropVideo", id: target.id });
          if (done) onStatus("動画を消して、静止画を残しました");
          setDroppingVideo(null);
          return done;
        }}
        open={Boolean(droppingVideo)}
        subject={droppingVideo ? clipLabel(droppingVideo) : undefined}
        title="動画を消して静止画だけ残しますか？"
        // v1.8.1 X6: files go to the recycle bin, as 「クリップ集から消す」.
        tone="danger"
      />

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
          onStatus(BOOKMARKLET_COPIED);
          return true;
        }}
        open={bookmarklet !== null}
        title={bookmarklet === "article" ? X_ARTICLE_BOOKMARKLET_TITLE : BOOKMARKLET_TITLE}
        tone="normal"
      />

      <ConfirmDialog
        cancelLabel="保存しない"
        confirmLabel="保存する"
        // v1.8.1 X6 (利用者 2026-12-12「題が言葉の途中で折れる」): the question is the title, the size
        // goes in the message; an X article's clip says 「元の記事」.
        message={
          largeVideo
            ? `動画は合わせて ${formatMegabytes(largeVideo.bytes)} あります。保存しない時は、静止画と元の${sourceWord(largeVideo.id)}へのリンクだけを残します。`
            : ""
        }
        onCancel={() => {
          setLargeVideo(null);
          if (videosChosenRef.current) {
            videosChosenRef.current = false;
            return;
          }
          onStatus("動画は保存せずに取り込みました");
        }}
        onConfirm={saveLargeVideos}
        open={Boolean(largeVideo)}
        processingLabel="保存しています…"
        title="動画を保存しますか？"
      />

      <ConfirmDialog
        cancelLabel="やめる"
        confirmLabel="取り込む"
        message="1 秒に 1 件ずつ取り込みます。途中で止められます。"
        onCancel={() => {
          if (!bulkStartRef.current) onStatus("取り込みをやめました");
          bulkStartRef.current = false;
          setBulkAsk(null);
        }}
        onConfirm={() => {
          const links = bulkAsk;
          bulkStartRef.current = true;
          if (links) void runBulk(links);
          return true;
        }}
        open={Boolean(bulkAsk)}
        title={bulkAsk ? `${bulkAsk.length} 件のリンクを取り込みますか？` : ""}
      />

      <ConfirmDialog
        cancelLabel="やめる"
        confirmLabel="続ける"
        message="前に閉じた時に、まとめての取り込みが途中でした。"
        onCancel={() => {
          if (!resumeChosenRef.current) writeQueue(collection.path, []);
          resumeChosenRef.current = false;
          setResumeAsk(null);
        }}
        onConfirm={() => {
          const links = resumeAsk;
          resumeChosenRef.current = true;
          if (links) void runBulk(links);
          return true;
        }}
        open={Boolean(resumeAsk) && !bulk}
        title={resumeAsk ? `取り込みが ${resumeAsk.length} 件残っています。続けますか？` : ""}
      />

      {lightbox ? (
        <ClipLightbox
          collectionPath={collection.path}
          index={lightbox.index}
          onClose={() => setLightbox(null)}
          onIndexChange={(index) =>
            setLightbox((current) => (current ? { ...current, index } : null))
          }
          photos={lightbox.photos}
        />
      ) : null}
    </div>
  );
}
