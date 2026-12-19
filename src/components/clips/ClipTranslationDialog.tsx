import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ClipPost, ClipXArticle } from "../../types";
import type { ExitPresenceAttributes } from "../ExitPresence";
import { UiIcon } from "../UiIcon";
import { ClipAvatar } from "./ClipCard";
import { articleSource, translationLines } from "./articleTranslation";
import { postText } from "./clipUtils";

// Match Rust's str::chars rather than HTML maxLength (UTF-16 code units).
const POST_LIMIT = 30_000;
const ARTICLE_LIMIT = 100_000;

type Props = {
  post: ClipPost;
  collectionPath: string;
  opener: HTMLElement;
  exitProps: ExitPresenceAttributes;
  onCancel: () => void;
  article?: ClipXArticle;
  onSave: (text: string, title?: string) => Promise<boolean>;
};

export function ClipTranslationDialog({
  post,
  article,
  collectionPath,
  opener,
  exitProps,
  onCancel,
  onSave,
}: Props) {
  const title = useId();
  const counter = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const original = useMemo(() => (article ? articleSource(article) : []), [article]);
  const existing = article ? article.translation?.text : post.translation;
  const limit = article ? ARTICLE_LIMIT : POST_LIMIT;
  const [draft, setDraft] = useState(existing ?? "");
  const [heading, setHeading] = useState(article?.translation?.title ?? "");
  const [copyLabel, setCopyLabel] = useState("原文をコピー");
  const copySource = async () => {
    try {
      await navigator.clipboard.writeText(original.join("\n"));
      setCopyLabel("コピーしました");
    } catch {
      setCopyLabel("コピーできませんでした");
    }
  };
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pasteRejected, setPasteRejected] = useState(false);
  const text = draft.trim();
  const count = Array.from(text).length;
  const overLimit = count > limit;
  const titleTooLong = Array.from(heading.trim()).length > 500;
  const changed = text !== existing || heading.trim() !== (article?.translation?.title ?? "");
  const canSave = !saving && !overLimit && !titleTooLong && count > 0 && changed;
  const lines = article && !overLimit ? translationLines(text).length : 0;

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    input.current?.focus();
    return () => {
      node.close();
      if (opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setFailed(false);
    if (await onSave(text, heading.trim())) {
      onCancel();
    } else {
      setSaving(false);
      setFailed(true);
      input.current?.focus();
    }
  };

  return (
    <dialog
      {...exitProps}
      aria-labelledby={title}
      aria-modal="true"
      className={`dropDialog clipTranslationDialog${article ? " clipTranslationDialog--article" : ""}`}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void save();
        }
      }}
      ref={dialog}
      role="dialog"
    >
      <div className="confirmDialogHeader">
        <h2 id={title}>
          {article && "記事の"}
          {existing ? "翻訳を編集" : "翻訳を入力"}
        </h2>
        <button
          aria-label="翻訳を閉じる"
          className="confirmDialogClose"
          disabled={saving}
          onClick={onCancel}
          type="button"
        >
          <UiIcon name="close" size={16} />
        </button>
      </div>
      <div className="clipTranslationFields app-scrollbar">
        <div className="clipTranslationSource app-scrollbar">
          <div>
            <ClipAvatar
              small
              media={post.author.avatar}
              name={post.author.name}
              collectionPath={collectionPath}
            />
            <strong>{post.author.name}</strong> @{post.author.screenName}
            {article && original.length > 0 && (
              <button type="button" className="clipInlineLink" onClick={copySource}>
                {copyLabel}
              </button>
            )}
          </div>
          {article && <strong dir="auto">{article.title}</strong>}
          <p dir="auto">{article ? original.join("\n") : postText(post)}</p>
        </div>
        {article && (
          <label className="fieldStack">
            <span>タイトルの訳（任意）</span>
            <input
              type="text"
              autoComplete="off"
              className="textInput"
              placeholder="空欄なら原題を表示します"
              value={heading}
              readOnly={saving}
              aria-invalid={titleTooLong}
              onChange={(event) => {
                setHeading(event.target.value);
                setFailed(false);
              }}
            />
          </label>
        )}
        <label className="fieldStack">
          <span>翻訳文</span>
          <textarea
            aria-describedby={counter}
            aria-invalid={overLimit}
            autoComplete="off"
            className="textInput app-scrollbar"
            dir="auto"
            onChange={(event) => {
              setPasteRejected(false);
              setFailed(false);
              setDraft(event.target.value);
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text/plain").trim();
              if (pasted.length <= limit) return;
              // A code point or CRLF in a textarea uses at most two UTF-16 units.
              if (
                pasted.length > 2 * limit ||
                Array.from(pasted.replace(/\r\n/g, "\n")).length > limit
              ) {
                event.preventDefault();
                setPasteRejected(true);
              }
            }}
            placeholder="翻訳した文章を貼り付けてください"
            readOnly={saving}
            ref={input}
            value={draft}
          />
        </label>
        <small id={counter}>
          {article && (
            <span>
              {!article.body?.length
                ? "保存されている原文は冒頭のみです。"
                : lines && lines !== original.length
                  ? `原文 ${original.length} 段落・訳文 ${lines} 段落。見出しや画像・動画の位置がずれることがあります。`
                  : "見出しや箇条書きも含め、原文の段落ごとに改行してください。"}
            </span>
          )}
          <span>
            {count.toLocaleString("ja-JP")} / {limit.toLocaleString("ja-JP")} 字
          </span>
        </small>
        {titleTooLong && (
          <p className="confirmDialogError" role="alert">
            タイトルは500字以内で入力してください。
          </p>
        )}
        {(overLimit || pasteRejected) && (
          <p className="confirmDialogError" role="alert">
            {pasteRejected && "貼り付けませんでした。"}
            訳文は{limit.toLocaleString("ja-JP")}字以内で入力してください。
          </p>
        )}
        {failed && (
          <p className="confirmDialogError" role="alert">
            保存できませんでした。入力した訳文は残っています。
          </p>
        )}
      </div>
      <div className="dialogActions formDialogActions">
        <button
          className="primaryButton"
          disabled={!canSave}
          onClick={() => void save()}
          type="button"
        >
          {saving ? "保存中…" : "決定"}
        </button>
        <button
          className="secondaryButton dialogCancelButton"
          disabled={saving}
          onClick={onCancel}
          type="button"
        >
          キャンセル
        </button>
      </div>
    </dialog>
  );
}
