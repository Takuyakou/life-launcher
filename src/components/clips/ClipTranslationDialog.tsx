import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ClipPost } from "../../types";
import type { ExitPresenceAttributes } from "../ExitPresence";
import { UiIcon } from "../UiIcon";
import { ClipAvatar } from "./ClipCard";
import { postText } from "./clipUtils";

// Match Rust's str::chars rather than HTML maxLength (UTF-16 code units).
const TRANSLATION_LIMIT = 30_000;
const limitMessage = "訳文は30,000字以内で入力してください。";

type Props = {
  post: ClipPost;
  collectionPath: string;
  opener: HTMLElement;
  exitProps: ExitPresenceAttributes;
  onCancel: () => void;
  onSave: (text: string) => Promise<boolean>;
};

export function ClipTranslationDialog({
  post,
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
  const [draft, setDraft] = useState(post.translation ?? "");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pasteRejected, setPasteRejected] = useState(false);
  const text = draft.trim();
  const count = Array.from(text).length;
  const overLimit = count > TRANSLATION_LIMIT;
  const canSave = !saving && !overLimit && count > 0 && text !== post.translation;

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
    if (await onSave(text)) {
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
      className="dropDialog clipTranslationDialog"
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
        <h2 id={title}>{post.translation ? "翻訳を編集" : "翻訳を入力"}</h2>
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
          </div>
          <p dir="auto">{postText(post)}</p>
        </div>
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
              if (pasted.length <= TRANSLATION_LIMIT) return;
              // A code point or CRLF in a textarea uses at most two UTF-16 units.
              if (
                pasted.length > 2 * TRANSLATION_LIMIT ||
                Array.from(pasted.replace(/\r\n/g, "\n")).length > TRANSLATION_LIMIT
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
        <small id={counter}>{count.toLocaleString("ja-JP")} / 30,000 字</small>
        {(overLimit || pasteRejected) && (
          <p className="confirmDialogError" role="alert">
            {pasteRejected && "貼り付けませんでした。"}
            {limitMessage}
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
