import { useId, useLayoutEffect, useRef, useState } from "react";
import type {
  ReactNode,
  PointerEvent as ReactPointerEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import type {
  ClipItem,
  ClipMedia,
  ClipPost,
  ClipSegment,
  ClipXArticle,
  ClipXArticleBlock,
} from "../../types";
import { translatedArticle } from "./articleTranslation";
import { clipMediaUrl } from "../../tauri";
import { tip } from "../../tooltip/tooltip";
import { UiIcon } from "../UiIcon";
import {
  clipLabel,
  clipScrollHost,
  clipToolbarHeight,
  formatClipDate,
  xArticleReadingMinutes,
  formatCount,
  formatDuration,
  formatSavedDay,
} from "./clipUtils";

// v1.8.0 C2: one clip, drawn like the post on X (or as an article / a link that could not be read).

function clipHref(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? value : undefined;
  } catch {
    return undefined;
  }
}

export type ClipCardActions = {
  showArticleOriginal: boolean;
  onToggleArticleTranslation: () => void;
  showOriginal: boolean;
  onToggleTranslation: () => void;
  onOpenUrl: (url: string) => void;
  onToggleFavorite: (item: ClipItem) => void;
  onOpenMenu: (item: ClipItem, x: number, y: number, opener: HTMLElement) => void;
  onOpenPhotos: (photos: ClipMedia[], index: number) => void;
  onMoveByKey: (item: ClipItem, delta: -1 | 1) => void;
  /** v1.8.1 X1・X2: how to bring an X article's or a long post's whole text (the bookmark's
      dialog). */
  onShowArticleBookmarklet: () => void;
};

type ClipCardProps = ClipCardActions & {
  item: ClipItem;
  collectionPath: string;
  reducedMotion: boolean;
  /** Only in 「自分の並び」 with nothing filtered: the card shows its handle. */
  reorderable: boolean;
  /** 0 for a clip in the list, more for a reply shown under one. */
  depth: number;
  dropMarker: "before" | "after" | null;
  dragging: boolean;
  /** v1.8.0 C3: just taken in, or already saved: lit for a moment. */
  flash: boolean;
  /** v1.8.0 C5: replies in this collection that answer this clip (all levels), and whether they show. */
  replyCount: number;
  repliesOpen: boolean;
  onToggleReplies: () => void;
  children?: ReactNode;
  /** v1.8.0 G1: the handle's pointer (the HTML drag does not run in the app's window on Windows,
      where the window takes the drags of files). The collection follows the pointer from here. */
  onReorderPointer: (item: ClipItem, event: ReactPointerEvent<HTMLElement>) => void;
};

const FAILURE_TEXT = "取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)";

function sourceLabel(item: ClipItem): string {
  if (item.kind === "post") return "元のポストを開く";
  if (item.kind === "article") return "元の記事を開く";
  return "元のリンクを開く";
}

function VerifiedBadge() {
  return (
    <svg aria-label="認証済み" className="clipVerified" role="img" viewBox="0 0 24 24">
      <circle cx="12" cy="12" fill="currentColor" r="10" />
      <path
        d="m7.5 12.3 3 3 6-6.3"
        fill="none"
        stroke="#ffffff"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.2"
      />
    </svg>
  );
}

export function ClipAvatar({
  media,
  name,
  collectionPath,
  small = false,
}: {
  media?: ClipMedia;
  name: string;
  collectionPath: string;
  small?: boolean;
}) {
  const className = small ? "clipAvatar clipAvatar--small" : "clipAvatar";
  if (media?.file) {
    return (
      <img alt="" className={className} src={clipMediaUrl(collectionPath, media.file)} />
    );
  }
  return (
    <span aria-hidden="true" className={`${className} clipAvatar--empty`}>
      {name.slice(0, 1)}
    </span>
  );
}

function Segments({
  segments,
  onOpenUrl,
}: {
  segments: ClipSegment[];
  onOpenUrl: (url: string) => void;
}) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === "text" || !segment.url ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <a
            className="clipLink"
            href={clipHref(segment.url)}
            key={index}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onOpenUrl(segment.url ?? "");
            }}
          >
            {segment.text}
          </a>
        ),
      )}
    </>
  );
}

/** Measure the uncut paragraph so wrapping, font changes and pasted text use the same limit. */
function PostExcerpt({
  segments,
  onOpenUrl,
  reducedMotion,
}: {
  segments: ClipSegment[];
  onOpenUrl: ClipCardActions["onOpenUrl"];
  reducedMotion: boolean;
}) {
  const id = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [canFold, setCanFold] = useState(false);

  useLayoutEffect(() => {
    const text = paragraph.current;
    if (!text) return;
    const measure = () => {
      const limit = 6 * parseFloat(getComputedStyle(text).lineHeight);
      const full = text.offsetHeight;
      if (!full) return;
      const overflows = full > limit + 1;
      setCanFold(overflows);
      // A clipped link must not take focus from the disclosure button.
      const edge = text.getBoundingClientRect().top + limit;
      for (const link of text.querySelectorAll("a")) {
        link.inert = !expanded && overflows && link.getBoundingClientRect().top >= edge - 1;
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    return () => observer.disconnect();
  }, [expanded, segments]);

  const toggle = () => {
    const text = paragraph.current;
    const box = text?.parentElement;
    if (!text || !box) return;
    const from = box.getBoundingClientRect().height;
    const to = expanded ? 6 * parseFloat(getComputedStyle(text).lineHeight) : text.offsetHeight;
    if (expanded) {
      // Keep the start of the post below the sticky toolbar when folding from far down.
      const list = box.closest<HTMLElement>(".clipList");
      const host = clipScrollHost(list);
      if (host) {
        const top = box.closest(".clipPost")?.getBoundingClientRect().top ?? box.getBoundingClientRect().top;
        const delta = top - host.getBoundingClientRect().top - clipToolbarHeight(list) - 12;
        if (delta < 0) host.scrollTop += delta;
      }
    }
    box.getAnimations().forEach((animation) => animation.cancel());
    if (!reducedMotion) {
      box.animate([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: 220,
        easing: "cubic-bezier(.2, .75, .25, 1)",
      });
    }
    setExpanded(!expanded);
  };

  return (
    <div>
      <div className="clipExcerptViewport" data-folded={canFold && !expanded} id={id}>
        <p className="clipText" ref={paragraph}>
          <Segments onOpenUrl={onOpenUrl} segments={segments} />
        </p>
      </div>
      {canFold && (
        <button
          aria-controls={id}
          aria-expanded={expanded}
          className="clipExcerptToggle"
          onClick={(event) => {
            event.stopPropagation();
            toggle();
          }}
          type="button"
        >
          {expanded ? "折りたたむ" : "さらに表示"}
          <UiIcon name="chevronDown" size={16} />
        </button>
      )}
    </div>
  );
}

function MediaGrid({
  media,
  collectionPath,
  reducedMotion,
  sourceUrl,
  onOpenUrl,
  onOpenPhotos,
}: {
  media: ClipMedia[];
  collectionPath: string;
  reducedMotion: boolean;
  sourceUrl: string;
  onOpenUrl: (url: string) => void;
  onOpenPhotos: (photos: ClipMedia[], index: number) => void;
}) {
  if (media.length === 0) return null;
  const photos = media.filter((entry) => entry.kind === "photo" && entry.file);
  const count = Math.min(media.length, 4);
  return (
    <div className={`clipMediaGrid clipMediaGrid--${count}`}>
      {media.slice(0, 4).map((entry, index) => {
        const poster = entry.poster ? clipMediaUrl(collectionPath, entry.poster) : undefined;
        if (entry.kind === "photo") {
          if (!entry.file) {
            return (
              <div className="clipMediaTile clipMediaTile--missing" key={index}>
                画像を保存していません
              </div>
            );
          }
          const photoIndex = photos.indexOf(entry);
          return (
            <button
              aria-label={entry.alt ? `画像を大きく表示: ${entry.alt}` : "画像を大きく表示"}
              className="clipMediaTile"
              key={index}
              onClick={(event) => {
                event.stopPropagation();
                onOpenPhotos(photos, Math.max(0, photoIndex));
              }}
              type="button"
            >
              <img
                alt={entry.alt ?? ""}
                src={clipMediaUrl(collectionPath, entry.file)}
                style={count === 1 && entry.width && entry.height
                  ? { aspectRatio: `${entry.width} / ${entry.height}` }
                  : undefined}
              />
            </button>
          );
        }
        if (!entry.file) {
          return (
            <div className="clipMediaTile clipMediaTile--video" key={index}>
              {poster ? <img alt="" src={poster} /> : null}
              <div className="clipVideoMissing">
                <span>動画は保存していません</span>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenUrl(sourceUrl);
                  }}
                  type="button"
                >
                  元のポストで見る
                </button>
              </div>
            </div>
          );
        }
        const src = clipMediaUrl(collectionPath, entry.file);
        const ratio =
          entry.width && entry.height ? { aspectRatio: `${entry.width} / ${entry.height}` } : {};
        return entry.kind === "gif" ? (
          <div className="clipMediaTile clipMediaTile--video" key={index}>
            <video
              aria-label="GIF"
              autoPlay={!reducedMotion}
              className="clipVideo"
              controls={reducedMotion}
              loop
              muted
              playsInline
              poster={poster}
              src={src}
              style={count === 1 ? ratio : undefined}
            />
            <span aria-hidden="true" className="clipGifBadge">
              GIF
            </span>
          </div>
        ) : (
          <div className="clipMediaTile clipMediaTile--video" key={index}>
            <video
              aria-label={
                entry.durationMs ? `動画 ${formatDuration(entry.durationMs)}` : "動画"
              }
              className="clipVideo"
              controls
              poster={poster}
              preload="metadata"
              src={src}
              style={count === 1 ? ratio : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

function OriginalPostText({
  post,
  actions,
  sourceUrl,
  reducedMotion,
}: {
  post: ClipPost;
  actions: ClipCardActions;
  sourceUrl: string;
  reducedMotion: boolean;
}) {
  if (!post.segments.length) return null;
  return post.truncated ? (
    <p className="clipText">
      <Segments onOpenUrl={actions.onOpenUrl} segments={post.segments} />
      {/* v1.8.0 G1: only the words are the link, not the 「…」 before them. */}
      {" … "}
      <button
        className="clipTextMore"
        onClick={(event) => {
          event.stopPropagation();
          actions.onOpenUrl(sourceUrl);
        }}
        type="button"
      >
        続きは元のポストで
      </button>
      {/* v1.8.1 X2: the whole text, from the bookmark. */}
      {" · "}
      <button
        className="clipTextMore"
        onClick={(event) => {
          event.stopPropagation();
          actions.onShowArticleBookmarklet();
        }}
        type="button"
      >
        全文を取り込む
      </button>
    </p>
  ) : (
    <PostExcerpt
      onOpenUrl={actions.onOpenUrl}
      reducedMotion={reducedMotion}
      segments={post.segments}
    />
  );
}

function PostBody({
  post,
  item,
  collectionPath,
  reducedMotion,
  actions,
  quoted = false,
}: {
  post: ClipPost;
  item: ClipItem;
  collectionPath: string;
  reducedMotion: boolean;
  actions: ClipCardActions;
  quoted?: boolean;
}) {
  const sourceUrl = quoted
    ? `https://x.com/${post.author.screenName}/status/${post.id}`
    : item.url;
  const totalVotes = post.poll?.options.reduce((sum, option) => sum + option.votes, 0) ?? 0;
  const topVotes = Math.max(0, ...(post.poll?.options.map((option) => option.votes) ?? [0]));
  const translation = !quoted && post.translation;
  const translated = translation && !actions.showOriginal;
  const body = useRef<HTMLDivElement>(null);
  const switchText = () => {
    const box = body.current;
    actions.onToggleTranslation();
    if (!box || reducedMotion) return;
    const from = box.getBoundingClientRect().height;
    box.getAnimations().forEach((animation) => animation.cancel());
    requestAnimationFrame(() => {
      if (!box.isConnected) return;
      box.animate(
        [{ height: `${from}px`, opacity: 0.25 }, { height: `${box.scrollHeight}px`, opacity: 1 }],
        { duration: 220, easing: "cubic-bezier(.2, .75, .25, 1)" },
      );
    });
  };
  return (
    <div className={quoted ? "clipPost clipPost--quoted" : "clipPost"}>
      {quoted ? null : (
        <ClipAvatar
          collectionPath={collectionPath}
          media={post.author.avatar}
          name={post.author.name}
        />
      )}
      <div className="clipPostMain">
        <div className="clipPostHeader">
          {quoted ? (
            <ClipAvatar
              collectionPath={collectionPath}
              media={post.author.avatar}
              name={post.author.name}
              small
            />
          ) : null}
          <strong className="clipAuthorName">{post.author.name}</strong>
          {post.author.verified ? <VerifiedBadge /> : null}
          <span className="clipAuthorMeta">
            @{post.author.screenName} · {formatClipDate(post.createdAt)}
          </span>
        </div>
        {post.replyTo ? (
          <div className="clipReplyTo">
            返信先:
            <a
              className="clipLink"
              href={`https://x.com/${post.replyTo.screenName}`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                actions.onOpenUrl(`https://x.com/${post.replyTo?.screenName ?? ""}`);
              }}
            >
              @{post.replyTo.screenName}
            </a>
          </div>
        ) : null}
        {translation ? (
          <div className="clipTranslation">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 5h12M8 2v3m3.5 0C11 10 8 14 2 17m2-9c1.5 3.3 3.7 5.4 7 7M12 21l5-13 5 13m-8-4h6" />
            </svg>
            {translated ? <span>翻訳済み ·</span> : null}
            <button type="button" onClick={switchText}>{translated ? "原文を表示" : "翻訳を表示"}</button>
          </div>
        ) : null}
        {translation ? (
          <div className="clipTranslationBody" ref={body}>
            {translated ? (
              <PostExcerpt
                key="translation"
                onOpenUrl={actions.onOpenUrl}
                reducedMotion={reducedMotion}
                segments={[{ kind: "text", text: translation }]}
              />
            ) : (
              <OriginalPostText actions={actions} post={post} reducedMotion={reducedMotion} sourceUrl={sourceUrl} />
            )}
          </div>
        ) : (
          <OriginalPostText actions={actions} post={post} reducedMotion={reducedMotion} sourceUrl={sourceUrl} />
        )}
        <MediaGrid
          collectionPath={collectionPath}
          media={post.media}
          onOpenPhotos={actions.onOpenPhotos}
          onOpenUrl={actions.onOpenUrl}
          reducedMotion={reducedMotion}
          sourceUrl={sourceUrl}
        />
        {post.poll ? (
          <div className="clipPoll">
            {post.poll.options.map((option, index) => {
              const percent = totalVotes === 0 ? 0 : Math.round((option.votes * 100) / totalVotes);
              return (
                <div
                  className={`clipPollOption${option.votes === topVotes && totalVotes > 0 ? " clipPollOption--top" : ""}`}
                  key={index}
                >
                  <span className="clipPollBar" style={{ width: `${percent}%` }} />
                  <span className="clipPollLabel">{option.label}</span>
                  <span className="clipPollPercent">{percent}%</span>
                </div>
              );
            })}
            <div className="clipPollMeta">
              {formatCount(totalVotes)} 票 ·{" "}
              {post.poll.closed ? "締め切り" : "保存した時点の結果"}
            </div>
          </div>
        ) : null}
        {post.card ? (
          <button
            className="clipLinkCard"
            onClick={(event) => {
              event.stopPropagation();
              actions.onOpenUrl(post.card?.url ?? "");
            }}
            type="button"
          >
            {post.card.image?.file ? (
              <img alt="" src={clipMediaUrl(collectionPath, post.card.image.file)} />
            ) : null}
            <span className="clipLinkCardText">
              <span className="clipLinkCardDomain">{post.card.domain}</span>
              <span className="clipLinkCardTitle">{post.card.title || post.card.url}</span>
            </span>
          </button>
        ) : null}
        {post.xArticle ? (
          <XArticleView
            actions={actions}
            article={post.xArticle}
            quoted={quoted}
            collectionPath={collectionPath}
            sourceUrl={sourceUrl}
          />
        ) : null}
        {post.quoted ? (
          <PostBody
            actions={actions}
            collectionPath={collectionPath}
            item={item}
            post={post.quoted}
            quoted
            reducedMotion={reducedMotion}
          />
        ) : null}
      </div>
    </div>
  );
}

/** v1.8.1 X1: an X article's blocks; a run of list items in one list. */
function XArticleBlocks({
  blocks,
  collectionPath,
  articleUrl,
  onOpenPhotos,
  onOpenUrl,
}: {
  blocks: ClipXArticleBlock[];
  collectionPath: string;
  articleUrl: string;
  onOpenPhotos: (photos: ClipMedia[], index: number) => void;
  onOpenUrl: (url: string) => void;
}) {
  const photos = blocks.flatMap((block) => (block.image?.file ? [block.image] : []));
  const out: ReactNode[] = [];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    const text = block.text ?? "";
    if (!text && block.kind === "paragraph") continue;
    if (block.kind === "item" || block.kind === "numbered") {
      const kind = block.kind;
      const items: string[] = [];
      while (index < blocks.length && blocks[index]!.kind === kind) {
        items.push(blocks[index]!.text ?? "");
        index += 1;
      }
      index -= 1;
      const List = kind === "numbered" ? "ol" : "ul";
      out.push(
        <List key={index}>
          {items.map((entry, at) => (
            <li key={at}>{entry}</li>
          ))}
        </List>,
      );
      continue;
    }
    switch (block.kind) {
      case "heading":
        out.push(<h4 key={index}>{text}</h4>);
        break;
      case "subheading":
        out.push(<h5 key={index}>{text}</h5>);
        break;
      case "quote":
        out.push(<blockquote key={index}>{text}</blockquote>);
        break;
      case "code":
        out.push(<pre key={index}>{text}</pre>);
        break;
      case "rule":
        out.push(<hr key={index} />);
        break;
      case "image": {
        const image = block.image;
        if (!image?.file) break;
        const at = photos.indexOf(image);
        out.push(
          <button
            aria-label={text ? `画像: ${text}` : "画像を大きく見る"}
            className="clipXArticlePicture"
            key={index}
            onClick={(event) => {
              event.stopPropagation();
              onOpenPhotos(photos, Math.max(0, at));
            }}
            type="button"
          >
            <img alt={text} loading="lazy" src={clipMediaUrl(collectionPath, image.file)} />
          </button>,
        );
        break;
      }
      case "video": {
        // v1.8.1 X4: a video of the article (read from its post's page), as a post's video.
        const video = block.image;
        if (!video) break;
        const poster = video.poster ? clipMediaUrl(collectionPath, video.poster) : undefined;
        out.push(
          video.file ? (
            <div className="clipMediaTile clipMediaTile--video clipXArticleVideo" key={index}>
              <video
                aria-label={text ? `動画: ${text}` : "動画"}
                className="clipVideo"
                controls
                poster={poster}
                preload="metadata"
                src={clipMediaUrl(collectionPath, video.file)}
              />
            </div>
          ) : (
            <div className="clipMediaTile clipMediaTile--video clipXArticleVideo" key={index}>
              {poster ? <img alt="" loading="lazy" src={poster} /> : null}
              <div className="clipVideoMissing">
                <span>動画は保存していません</span>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenUrl(articleUrl);
                  }}
                  type="button"
                >
                  元の記事で見る
                </button>
              </div>
            </div>
          ),
        );
        break;
      }
      default:
        out.push(<p key={index}>{text}</p>);
    }
  }
  return <>{out}</>;
}

/** v1.8.1 X1: an X article. Folded, its title and the start of its text; 「全文を読む」 opens the
    whole text when it was brought by the bookmark. Without it, how to bring it.
    v1.8.1 X4: the body is read from the post's page when the post is taken. */
function XArticleView({
  article: source,
  quoted,
  collectionPath,
  sourceUrl,
  actions,
}: {
  article: ClipXArticle;
  quoted: boolean;
  collectionPath: string;
  sourceUrl: string;
  actions: ClipCardActions;
}) {
  const [expanded, setExpanded] = useState(false);
  const canSwitch = !quoted && !!source.translation;
  const translated = canSwitch && !actions.showArticleOriginal;
  const article = translated ? translatedArticle(source) : source;
  const body = article.body ?? [];
  const lead = body
    .filter((block) => !block.image && block.kind !== "rule" && block.text)
    .slice(0, 4)
    .map((block) => block.text)
    .join("\n");
  return (
    <div className="clipArticle clipArticle--x">
      {article.cover?.file ? (
        <img alt="" className="clipArticleImage" src={clipMediaUrl(collectionPath, article.cover.file)} />
      ) : null}
      <div className="clipArticleMeta">X の記事
        {canSwitch && (
          <span className="clipTranslation">
            {translated && <span>翻訳済み ·</span>}
            <button type="button" onClick={(event) => {
              event.stopPropagation();
              actions.onToggleArticleTranslation();
            }}>{translated ? "原文を表示" : "翻訳を表示"}</button>
          </span>
        )}
      </div>
      <div className="clipArticleTitle">{article.title}</div>
      {body.length === 0 ? (
        <>
          <p className="clipArticleExcerpt">{article.preview}</p>
          <p className="clipArticleNote">
            記事は書き出しだけ保存しています。
            <button
              className="clipInlineLink"
              onClick={(event) => {
                event.stopPropagation();
                actions.onShowArticleBookmarklet();
              }}
              type="button"
            >
              本文を取り込む
            </button>
          </p>
        </>
      ) : expanded ? (
        <div className="clipArticleBody clipXArticleBody">
          <XArticleBlocks
            articleUrl={article.url || sourceUrl}
            blocks={body}
            collectionPath={collectionPath}
            onOpenPhotos={actions.onOpenPhotos}
            onOpenUrl={actions.onOpenUrl}
          />
        </div>
      ) : (
        <p className="clipArticleExcerpt clipXArticleLead">{lead || article.preview}</p>
      )}
      <div className="clipArticleActions">
        {body.length > 0 ? (
          <button
            aria-expanded={expanded}
            className="clipArticleToggle"
            onClick={(event) => {
              event.stopPropagation();
              const card = event.currentTarget.closest<HTMLElement>(".clipCard");
              setExpanded((current) => !current);
              // Folding a long article: the card comes back into view.
              if (expanded) {
                window.requestAnimationFrame(() => card?.scrollIntoView({ block: "nearest" }));
              }
            }}
            type="button"
          >
            {expanded ? "閉じる" : `全文を読む(約 ${xArticleReadingMinutes(body)} 分)`}
          </button>
        ) : null}
        <button
          className="clipArticleToggle"
          onClick={(event) => {
            event.stopPropagation();
            actions.onOpenUrl(article.url || sourceUrl);
          }}
          type="button"
        >
          <UiIcon name="external" size={16} />
          元の記事を開く
        </button>
      </div>
    </div>
  );
}

function ArticleBody({
  item,
  collectionPath,
}: {
  item: ClipItem;
  collectionPath: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const article = item.article;
  if (!article) return null;
  const published = article.publishedAt ? formatClipDate(article.publishedAt) : "";
  return (
    <div className="clipArticle">
      {article.image?.file ? (
        <img
          alt=""
          className="clipArticleImage"
          src={clipMediaUrl(collectionPath, article.image.file)}
        />
      ) : null}
      <div className="clipArticleMeta">
        {[article.site, published].filter(Boolean).join(" · ")}
      </div>
      <div className="clipArticleTitle">{article.title}</div>
      {expanded ? (
        <div className="clipArticleBody">
          {article.paragraphs.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
      ) : article.excerpt ? (
        <p className="clipArticleExcerpt">{article.excerpt}</p>
      ) : null}
      {article.paragraphs.length > 0 ? (
        <button
          aria-expanded={expanded}
          className="clipArticleToggle"
          onClick={(event) => {
            event.stopPropagation();
            setExpanded((current) => !current);
          }}
          type="button"
        >
          {expanded ? "閉じる" : "全文を読む"}
        </button>
      ) : null}
    </div>
  );
}

export function ClipCard(props: ClipCardProps) {
  const { item, collectionPath, reducedMotion } = props;
  const actions: ClipCardActions = props;
  const metrics = item.post?.metrics;
  const savedDay = formatSavedDay(item.savedAt);
  const openMenuFrom = (target: HTMLElement, x: number, y: number) =>
    props.onOpenMenu(item, x, y, target);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      props.onMoveByKey(item, event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      openMenuFrom(event.currentTarget, rect.right - 220, rect.top + 40);
    }
  };

  return (
    <article
      aria-label={clipLabel(item)}
      className={`clipCard${props.reorderable ? " clipCard--reorderable" : ""}${props.dragging ? " clipCard--dragging" : ""}${props.flash ? " clipCard--flash" : ""}${props.dropMarker ? ` clipCard--drop-${props.dropMarker}` : ""}`}
      data-clip-depth={props.depth}
      data-clip-id={item.id}
      onContextMenu={(event: ReactMouseEvent<HTMLElement>) => {
        if ((event.target as HTMLElement).closest("video")) return;
        event.preventDefault();
        // A reply lives inside the parent card. Only the innermost card owns this menu.
        event.stopPropagation();
        openMenuFrom(event.currentTarget, event.clientX, event.clientY);
      }}
      onKeyDown={onKeyDown}
      tabIndex={0}
    >
      {props.reorderable ? (
        <span
          aria-hidden="true"
          className="clipCardGrip"
          onLostPointerCapture={(event) => props.onReorderPointer(item, event)}
          onPointerCancel={(event) => props.onReorderPointer(item, event)}
          onPointerDown={(event) => props.onReorderPointer(item, event)}
          onPointerMove={(event) => props.onReorderPointer(item, event)}
          onPointerUp={(event) => props.onReorderPointer(item, event)}
          {...tip("ドラッグで並べ替え(Alt+↑↓ でも)")}
        >
          <UiIcon name="grip" size={16} />
        </span>
      ) : null}
      <button
        aria-haspopup="menu"
        aria-label={`${clipLabel(item)}の操作`}
        className="clipCardMenu"
        onClick={(event) => {
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          openMenuFrom(event.currentTarget, rect.right - 220, rect.bottom + 4);
        }}
        {...tip("操作")}
        type="button"
      >
        <span aria-hidden="true">…</span>
      </button>
      {item.kind === "post" && item.post ? (
        <PostBody
          actions={actions}
          collectionPath={collectionPath}
          item={item}
          post={item.post}
          reducedMotion={reducedMotion}
        />
      ) : item.kind === "article" && item.article ? (
        <ArticleBody collectionPath={collectionPath} item={item} />
      ) : (
        <div className="clipFailed">
          <p className="clipFailedReason">{item.failure ?? FAILURE_TEXT}</p>
          <a
            className="clipLink"
            href={clipHref(item.url)}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              props.onOpenUrl(item.url);
            }}
          >
            {item.url}
          </a>
        </div>
      )}
      <div className="clipCardFooter">
        <button
          aria-label={item.favorite ? "お気に入りから外す" : "お気に入りにする"}
          aria-pressed={item.favorite}
          className="clipFavorite"
          onClick={(event) => {
            event.stopPropagation();
            props.onToggleFavorite(item);
          }}
          type="button"
        >
          <UiIcon name="heart" size={16} />
          {item.favorite ? <span>お気に入り</span> : null}
        </button>
        {metrics &&
        (metrics.replies !== undefined ||
          metrics.reposts !== undefined ||
          metrics.likes !== undefined) ? (
          <span className="clipMetrics" {...tip(`${savedDay} に保存した時点の数`)}>
            {metrics.replies !== undefined ? <span>返信 {formatCount(metrics.replies)}</span> : null}
            {metrics.reposts !== undefined ? (
              <span>リポスト {formatCount(metrics.reposts)}</span>
            ) : null}
            {metrics.likes !== undefined ? <span>いいね {formatCount(metrics.likes)}</span> : null}
          </span>
        ) : null}
        <span className="clipFooterSpacer" />
        <button
          className="clipOpenSource"
          onClick={(event) => {
            event.stopPropagation();
            props.onOpenUrl(item.url);
          }}
          type="button"
        >
          <UiIcon name="external" size={16} />
          {sourceLabel(item)}
        </button>
      </div>
      {props.replyCount > 0 ? (
        <div className="clipReplies">
          <button
            aria-expanded={props.repliesOpen}
            className="clipRepliesToggle"
            onClick={(event) => {
              event.stopPropagation();
              props.onToggleReplies();
            }}
            type="button"
          >
            <UiIcon name={props.repliesOpen ? "chevronDown" : "chevronRight"} size={16} />
            返信 {props.replyCount} 件
          </button>
          {props.repliesOpen ? <div className="clipRepliesList">{props.children}</div> : null}
        </div>
      ) : null}
    </article>
  );
}

