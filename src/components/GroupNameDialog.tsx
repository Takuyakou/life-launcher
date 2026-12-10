import { useState } from "react";
import { probeRender } from "../app/renderProbe";
import { useDialogDraft } from "../app/useDialogDraft";
import type { ExitPresenceAttributes } from "./ExitPresence";

type GroupNameDialogProps = {
  mode: "add" | "rename";
  value: string;
  onChange: (value: string) => void;
  /** v1.8.0 D2: (add only) also make a dictionary page of the same name. */
  alsoPage?: boolean;
  onAlsoPageChange?: (value: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** V164 (E1): attributes for the close motion; the backdrop is removed when it ends. */
  exitProps?: ExitPresenceAttributes;
};

/** Modal dialog for adding or renaming a sidebar group without altering dialog focus structure. */
export function GroupNameDialog({
  mode,
  value,
  onChange,
  alsoPage = false,
  onAlsoPageChange,
  onConfirm,
  onCancel,
  exitProps,
}: GroupNameDialogProps) {
  const isAdd = mode === "add";

  return (
    <div className="modalBackdrop" role="presentation" {...exitProps}>
      <div aria-hidden="true" className="modalDragBand" data-tauri-drag-region="" />
      <section
        aria-label={isAdd ? "グループ追加" : "グループ名変更"}
        aria-modal="true"
        className="dropDialog"
        role="dialog"
        tabIndex={-1}
      >
        <div>
          <p className="eyebrow">Group</p>
          <h2>{isAdd ? "グループを追加" : "名前を変更"}</h2>
        </div>

        <label className="fieldStack">
          <span>グループ名</span>
          <input autoComplete="off"
            autoFocus
            className="textInput"
            maxLength={40}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onConfirm();
              }
              if (event.key === "Escape") {
                onCancel();
              }
            }}
            placeholder={isAdd ? "例: 仕事" : undefined}
            value={value}
          />
        </label>

        {isAdd && onAlsoPageChange ? (
          <label className="projectWeeklyFocusToggle">
            <input
              checked={alsoPage}
              onChange={(event) => onAlsoPageChange(event.target.checked)}
              type="checkbox"
            />
            <span>辞書にも同じ名前のページを作る</span>
          </label>
        ) : null}

        <div className="dialogActions formDialogActions">
          <button
            className="primaryButton"
            disabled={!value.trim()}
            onClick={onConfirm}
            type="button"
          >
            {isAdd ? "追加" : "保存"}
          </button>
          <button
            className="secondaryButton dialogCancelButton"
            onClick={onCancel}
            type="button"
          >
            キャンセル
          </button>
        </div>
      </section>
    </div>
  );
}

// V170 A7: the group dialogs keep the name being typed. App keeps only the value each was opened
// with (also its "open" flag) and gets the name back when the dialog is confirmed.
type GroupNameHostProps = Omit<
  GroupNameDialogProps,
  "value" | "onChange" | "onConfirm" | "alsoPage" | "onAlsoPageChange"
> & {
  opened: string;
  onConfirm: (value: string, alsoPage: boolean) => void;
};

export function GroupNameHost({ opened, onConfirm, ...rest }: GroupNameHostProps) {
  probeRender("GroupNameHost");
  const [value, setValue] = useDialogDraft(opened);
  // v1.8.0 D2: on by default (a new group usually wants the same page in the dictionary).
  const [alsoPage, setAlsoPage] = useState(true);
  return (
    <GroupNameDialog
      {...rest}
      alsoPage={alsoPage}
      onAlsoPageChange={rest.mode === "add" ? setAlsoPage : undefined}
      onChange={setValue}
      onConfirm={() => onConfirm(value, alsoPage)}
      value={value}
    />
  );
}
