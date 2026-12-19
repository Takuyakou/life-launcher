import { useId, useRef, useState } from "react";
import { tip } from "../../tooltip/tooltip";
import { UiIcon } from "../UiIcon";

export function ClipHeading({
  name,
  disabled,
  onRename,
}: {
  name: string;
  disabled: boolean;
  onRename: (name: string) => Promise<void>;
}) {
  const errorId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const done = () => {
    setDraft(null);
    setError("");
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  };
  if (draft === null)
    return (
      <button
        type="button"
        ref={button}
        className="clipRename"
        aria-label={name + "の名前を変更"}
        {...tip("名前を変更")}
        disabled={disabled}
        onClick={() => setDraft(name)}
      >
        <strong>{name}</strong>
        <UiIcon name="edit" size={16} />
      </button>
    );
  const value = draft.trim();
  return (
    <form
      className="clipRenameEdit formDialogActions"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (!pending) done();
        }
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending || disabled) return;
        if (!value || [...value].length > 48) {
          setError("名前を1〜48文字で入力してください");
          return;
        }
        if (value === name) {
          done();
          return;
        }
        setPending(true);
        setError("");
        try {
          await onRename(value);
          done();
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          if (document.activeElement === document.body) input.current?.focus({ preventScroll: true });
        } finally {
          setPending(false);
        }
      }}
    >
      <input
        autoComplete="off"
        aria-label="クリップ集の名前"
        aria-invalid={!!error}
        aria-describedby={error ? errorId : undefined}
        ref={input}
        value={draft}
        readOnly={pending}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          setError("");
        }}
      />
      <button
        type="submit"
        aria-label="保存"
        className="primaryButton"
        disabled={pending || disabled}
      >
        <UiIcon name="check" size={16} />
        <span>保存</span>
      </button>
      <button
        type="button"
        aria-label="キャンセル"
        className="secondaryButton dialogCancelButton"
        disabled={pending}
        onClick={done}
      >
        <UiIcon name="close" size={16} />
        <span>キャンセル</span>
      </button>
      {error && (
        <div id={errorId} role="alert">
          {error}
        </div>
      )}
    </form>
  );
}
