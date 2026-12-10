import { useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent } from "react";
import { AnimatePresence } from "motion/react";
import type { ClipCollection, ClipEdit, ClipItem, ClipMedia } from "../../types";
import { editClipCollection, openInstructionFolder } from "../../tauri";
import { ConfirmDialog } from "../ConfirmDialog";
import { ContextMenu, ContextMenuItem } from "../ContextMenu";
import { ExitPresence } from "../ExitPresence";
import { UiIcon } from "../UiIcon";
import { ClipCard } from "./ClipCard";
import { ClipLightbox } from "./ClipLightbox";
import {
  CLIP_SORTS,
  clipLabel,
  clipMarkdown,
  filterClips,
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
                  className="contextMenuDanger contextMenuSeparatorBefore"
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
