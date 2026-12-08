import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { UiIcon } from "./components/UiIcon";
import { ExitPresence } from "./components/ExitPresence";
import { tip } from "./tooltip/tooltip";

export type InstructionChoice = { path: string; label: string };

type Props = {
  choices: InstructionChoice[];
  error: string | null;
  loading: boolean;
  onChange: (path: string) => void;
  onRetry: () => void;
  selectedPath: string;
  /** "chips" hides the built-in header/selection/opener; the caller draws the chips and opens the dialog. */
  chrome?: "full" | "chips";
  /** Controlled dialog visibility (used with chrome="chips"). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function InstructionPicker({
  choices,
  error,
  loading,
  onChange,
  onRetry,
  selectedPath,
  chrome = "full",
  open: controlledOpen,
  onOpenChange,
}: Props) {
  const [localOpen, setLocalOpen] = useState(false);
  const dialogOpen = controlledOpen ?? localOpen;
  const [draftPath, setDraftPath] = useState("");
  const [query, setQuery] = useState("");
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const selectedPathRef = useRef(selectedPath);
  selectedPathRef.current = selectedPath;
  const wasDialogOpenRef = useRef(false);
  const selectedChoice = choices.find((choice) => choice.path === selectedPath);
  const rows = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const available = selectedPath && !choices.some((choice) => choice.path === selectedPath)
      ? [{ path: selectedPath, label: "現在の設定（登録フォルダ内に見つかりません）" }, ...choices]
      : choices;
    return normalized
      ? available.filter((choice) => choice.label.toLocaleLowerCase().includes(normalized))
      : available;
  }, [choices, query, selectedPath]);

  const setDialogOpen = (next: boolean) => {
    if (controlledOpen === undefined) setLocalOpen(next);
    onOpenChange?.(next);
  };

  const close = () => {
    setDialogOpen(false);
    window.requestAnimationFrame(() => openerRef.current?.focus());
  };
  const show = () => {
    setDialogOpen(true);
  };

  // Reset the draft whenever the dialog opens (also for the controlled chips variant).
  useEffect(() => {
    if (dialogOpen === wasDialogOpenRef.current) return;
    wasDialogOpenRef.current = dialogOpen;
    if (!dialogOpen) return;
    setDraftPath(selectedPathRef.current);
    setQuery("");
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }, [dialogOpen]);

  return (
    <div
      className={
        chrome === "chips" ? "instructionPicker instructionPicker--chips" : "instructionPicker"
      }
    >
      {chrome === "full" ? (
        <>
          <div className="instructionPickerHeader">
            <div>
              <strong>手順書</strong>
              <span>開始時に確認したいMarkdown・TXT・HTMLなど</span>
            </div>
            <button className="secondaryButton instructionPickerOpen" disabled={loading} onClick={show} ref={openerRef} type="button">
              {loading ? "読み込み中…" : "手順書を選ぶ"}
            </button>
          </div>
          <div className="instructionPickerSelection">
            <UiIcon name="fileText" size={16} />
            <span {...tip(selectedChoice ? selectedChoice.label : selectedPath || undefined, {
              overflow: Boolean(selectedChoice),
            })}>
              {selectedPath ? (selectedChoice?.label ?? "現在の設定") : "手順書は選択されていません"}
            </span>
            {selectedPath ? (
              <button aria-label="手順書の選択を解除" onClick={() => onChange("")} type="button">
                <UiIcon name="close" size={16} />
              </button>
            ) : null}
          </div>
          {error ? (
            <div className="projectInstructionLoadError" role="status">
              <small>一覧を読み込めません: {error}</small>
              <button onClick={onRetry} type="button">再読み込み</button>
            </div>
          ) : null}
        </>
      ) : null}
      <AnimatePresence initial={false}>
        {dialogOpen && (
          <ExitPresence key="instruction-picker">
            {(_exiting, exitProps) => (
              <div className="modalBackdrop startEnvironmentBackdrop" role="presentation" {...exitProps}>
                <section
                  aria-label="手順書を選ぶ"
                  aria-modal="true"
                  className="dropDialog instructionPickerDialog"
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    event.stopPropagation();
                    close();
                  }}
                  role="dialog"
                >
                  <header className="startEnvironmentDialogHeader">
                    <div><p className="eyebrow">Instruction</p><h2>手順書を選ぶ</h2></div>
                    <span className="startEnvironmentCount">{draftPath ? "1 / 1" : "0 / 1"}</span>
                  </header>
                  <label className="startEnvironmentSearch">
                    <span className="srOnly">手順書を検索</span>
                    <input autoComplete="off"
                      className="textInput"
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="名前・フォルダから検索"
                      ref={searchRef}
                      type="search"
                      value={query}
                    />
                  </label>
                  <div className="startEnvironmentOptions app-scrollbar" role="listbox">
                    <button
                      aria-selected={!draftPath}
                      className={!draftPath ? "startEnvironmentOption startEnvironmentOption--selected" : "startEnvironmentOption"}
                      onClick={() => setDraftPath("")}
                      role="option"
                      type="button"
                    >
                      <UiIcon name="close" size={18} />
                      <span className="startEnvironmentOptionCopy"><strong>手順書なし</strong></span>
                      <span aria-hidden="true" className="startEnvironmentOptionState">{!draftPath ? "✓" : ""}</span>
                    </button>
                    {rows.map((choice) => {
                      const selected = draftPath === choice.path;
                      return (
                        <button
                          aria-selected={selected}
                          className={selected ? "startEnvironmentOption startEnvironmentOption--selected" : "startEnvironmentOption"}
                          key={choice.path}
                          onClick={() => setDraftPath(choice.path)}
                          role="option"
                          type="button"
                        >
                          <UiIcon name="fileText" size={18} />
                          <span className="startEnvironmentOptionCopy"><strong>{choice.label}</strong></span>
                          <span aria-hidden="true" className="startEnvironmentOptionState">{selected ? "✓" : ""}</span>
                        </button>
                      );
                    })}
                    {rows.length === 0 ? <p className="startEnvironmentNoResults">該当する手順書はありません</p> : null}
                  </div>
                  <div className="dialogActions formDialogActions">
                    <button className="primaryButton" onClick={() => { onChange(draftPath); close(); }} type="button">選択</button>
                    <button className="secondaryButton dialogCancelButton" onClick={close} type="button">キャンセル</button>
                  </div>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
    </div>
  );
}
