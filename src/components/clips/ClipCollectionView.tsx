import { useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent } from "react";
import { AnimatePresence } from "motion/react";
import type {
  ClipCollection,
  ClipEdit,
  ClipImportResult,
  ClipItem,
  ClipMedia,
} from "../../types";
import {
  cancelClipImport,
  editClipCollection,
  fetchClipPage,
  importClip,
  openInstructionFolder,
  saveClipArticle,
  saveClipVideos,
} from "../../tauri";
import { tip } from "../../tooltip/tooltip";
import { ConfirmDialog } from "../ConfirmDialog";
import { ContextMenu, ContextMenuItem } from "../ContextMenu";
import { ExitPresence } from "../ExitPresence";
import { UiIcon } from "../UiIcon";
import { ClipCard } from "./ClipCard";
import { ClipLightbox } from "./ClipLightbox";
import { decodePage, readArticle } from "./readArticle";
import {
  CLIP_SORTS,
  clipLabel,
  clipMarkdown,
  extractLinks,
  filterClips,
  formatMegabytes,
  isXPostLink,
  readClipSort,
  sortClips,
  writeClipSort,
  type ClipSort,
} from "./clipUtils";

type ClipCollectionViewProps = {
  collection: ClipCollection;
  reducedMotion: boolean;
  onCollectionChange: (collection: ClipCollection) => void;
  onOpenUrl: (url: string) => void;
  onStatus: (message: string, tone?: "neutral" | "error") => void;
};

type MenuState = { item: ClipItem; x: number; y: number; opener: HTMLElement };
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
  reducedMotion,
  onCollectionChange,
  onOpenUrl,
  onStatus,
}: ClipCollectionViewProps) {
  const [sort, setSort] = useState<ClipSort>(readClipSort);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(
    null,
  );
  const [removing, setRemoving] = useState<ClipItem | null>(null);
  const [lightbox, setLightbox] = useState<{ photos: ClipMedia[]; index: number } | null>(null);
  const [linkText, setLinkText] = useState("");
  const [importing, setImporting] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [largeVideo, setLargeVideo] = useState<{ id: string; bytes: number } | null>(null);
  // The confirm dialog closes through onCancel after 「保存する」 too; this tells the two apart.
  const videosChosenRef = useRef(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropState | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const items = collection.items;
  const favoriteCount = items.filter((item) => item.favorite).length;
  const searching = query.trim().length > 0;
  const visible = useMemo(
    () => sortClips(filterClips(items, { favoritesOnly, query }), sort),
    [favoritesOnly, items, query, sort],
  );
  const canReorder = sort === "custom" && !favoritesOnly && !searching;

  // Ctrl+F finds in the collection while it is open (the viewer has no other Ctrl+F).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    // Capture: a handler below may stop the key before it reaches the window.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const runEdit = async (edit: ClipEdit): Promise<boolean> => {
    try {
      onCollectionChange(await editClipCollection(collection.path, edit));
      return true;
    } catch (error) {
      onStatus(`クリップ集を保存できません: ${errorText(error)}`, "error");
      return false;
    }
  };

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
      setFavoritesOnly(false);
      setQuery("");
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
    setImporting(true);
    onStatus(retry ? "取り込み直しています…" : "取り込んでいます…");
    try {
      const result = isXPostLink(url)
        ? await importClip(collection.path, url, { replace: retry })
        : await importArticle(url, retry);
      applyImport(result, retry);
      return result;
    } catch (error) {
      onStatus(`取り込めません: ${errorText(error)}`, "error");
      return null;
    } finally {
      setImporting(false);
    }
  };

  const importFromField = async () => {
    if (importing) return;
    const links = extractLinks(linkText);
    const [first] = links;
    if (!first) {
      onStatus("リンクが見つかりません", "error");
      return;
    }
    if (links.length > 1) {
      onStatus("リンクは 1 件ずつ貼ってください", "error");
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

  const focusCard = (id: string) => {
    window.requestAnimationFrame(() => {
      listRef.current
        ?.querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(id)}"]`)
        ?.focus();
    });
  };

  const moveBy = async (item: ClipItem, delta: -1 | 1) => {
    if (!canReorder) {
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

  const openFolder = async () => {
    try {
      await openInstructionFolder(collection.path);
    } catch (error) {
      onStatus(errorText(error), "error");
    }
  };

  const onDragStart = (item: ClipItem, event: ReactDragEvent<HTMLElement>) => {
    if (!canReorder) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", item.id);
    setDragId(item.id);
  };

  const onDragOver = (item: ClipItem, event: ReactDragEvent<HTMLElement>) => {
    if (!dragId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    setDrop((current) =>
      current?.id === item.id && current.position === position ? current : { id: item.id, position },
    );
  };

  const onDrop = async (item: ClipItem, event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    const sourceId = dragId;
    const position = drop?.id === item.id ? drop.position : "before";
    setDragId(null);
    setDrop(null);
    if (!sourceId || sourceId === item.id) return;
    const from = items.findIndex((entry) => entry.id === sourceId);
    const at = items.findIndex((entry) => entry.id === item.id);
    if (from < 0 || at < 0) return;
    let to = position === "before" ? at : at + 1;
    if (from < to) to -= 1;
    if (to !== from) await runEdit({ type: "move", id: sourceId, toIndex: to });
  };

  const menuItem = menu?.item;
  const menuIndex = menuItem ? items.findIndex((entry) => entry.id === menuItem.id) : -1;
  const sortLabel = CLIP_SORTS.find((entry) => entry.id === sort)?.label ?? "自分の並び";

  return (
    <div className="clipCollection" data-clip-count={items.length}>
      <div className="clipToolbar">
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
            placeholder="ポストや記事のリンクを貼る"
            rows={1}
            spellCheck={false}
            value={linkText}
          />
          {importing ? (
            <button
              className="clipImportButton"
              onClick={() => void cancelClipImport()}
              type="button"
            >
              <UiIcon name="stop" size={16} />
              止める
            </button>
          ) : (
            <button
              aria-disabled={linkText.trim() === "" || undefined}
              className={`clipImportButton${linkText.trim() === "" ? " clipImportButton--empty" : ""}`}
              {...tip(linkText.trim() === "" ? "リンクを貼ってください" : "取り込む")}
              type="submit"
            >
              <UiIcon name="download" size={16} />
              取り込む
            </button>
          )}
        </form>
        <div className="clipToolbarRow">
          <div aria-label="表示する範囲" className="clipFilter" role="group">
            <button
              aria-pressed={!favoritesOnly}
              className="clipFilterButton"
              onClick={() => setFavoritesOnly(false)}
              type="button"
            >
              すべて <span className="clipFilterCount">{items.length}</span>
            </button>
            <button
              aria-pressed={favoritesOnly}
              className="clipFilterButton clipFilterButton--favorite"
              onClick={() => setFavoritesOnly(true)}
              type="button"
            >
              <UiIcon name="heart" size={16} />
              お気に入り <span className="clipFilterCount">{favoriteCount}</span>
            </button>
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
        </div>
      </div>

      <div className="clipList" ref={listRef}>
        {items.length === 0 ? (
          <div className="instructionEmptyState">
            <UiIcon className="clipCollectionEmptyIcon" name="clips" size={24} />
            <strong>クリップはまだありません</strong>
            <span>X のポストや記事のリンクを取り込むと、ここに並びます。</span>
          </div>
        ) : visible.length === 0 ? (
          <div className="instructionEmptyState">
            <strong>
              {searching ? "見つかりません" : "お気に入りはまだありません"}
            </strong>
            <span>
              {searching
                ? "ほかの言葉で探すか、Esc で検索を消してください。"
                : "カードの ♥ を押すと、ここに集まります。"}
            </span>
          </div>
        ) : (
          visible.map((item) => (
            <ClipCard
              collectionPath={collection.path}
              draggable={canReorder}
              dragging={dragId === item.id}
              flash={flashId === item.id}
              dropMarker={drop?.id === item.id && dragId !== item.id ? drop.position : null}
              item={item}
              key={item.id}
              onDragEnd={() => {
                setDragId(null);
                setDrop(null);
              }}
              onDragOver={onDragOver}
              onDragStart={onDragStart}
              onDrop={(target, event) => void onDrop(target, event)}
              onMoveByKey={(target, delta) => void moveBy(target, delta)}
              onOpenMenu={(target, x, y, opener) => setMenu({ item: target, x, y, opener })}
              onOpenPhotos={(photos, index) => setLightbox({ photos, index })}
              onOpenUrl={onOpenUrl}
              onToggleFavorite={(target) =>
                void runEdit({ type: "favorite", id: target.id, value: !target.favorite })
              }
              reducedMotion={reducedMotion}
            />
          ))
        )}
      </div>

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
                    void copy(clipMarkdown(menuItem), "文をコピーしました(Markdown)");
                  }}
                >
                  文だけコピー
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

      <ConfirmDialog
        confirmLabel="消す"
        message="保存した画像と動画は、ごみ箱へ移します。"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const target = removing;
          if (!target) return true;
          const done = await runEdit({ type: "remove", id: target.id });
          if (done) onStatus("クリップを消しました");
          setRemoving(null);
          return done;
        }}
        open={Boolean(removing)}
        subject={removing ? clipLabel(removing) : undefined}
        title="このクリップをクリップ集から消しますか？"
        tone="danger"
      />

      <ConfirmDialog
        cancelLabel="保存しない"
        confirmLabel="保存する"
        message="保存しない時は、最初のコマと元のポストへのリンクだけを残します。"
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
        title={
          largeVideo
            ? `動画が合わせて ${formatMegabytes(largeVideo.bytes)} あります。保存しますか？`
            : ""
        }
      />

      {lightbox ? (
        <ClipLightbox
          collectionPath={collection.path}
          index={lightbox.index}
          onClose={() => setLightbox(null)}
          onIndexChange={(index) => setLightbox((current) => (current ? { ...current, index } : null))}
          photos={lightbox.photos}
        />
      ) : null}
    </div>
  );
}
