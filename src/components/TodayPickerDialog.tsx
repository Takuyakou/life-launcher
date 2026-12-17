import { createPortal } from "react-dom";
import { TodayPickerFilters, TodayPickerSources } from "./TodayPickerSources";
import { useTodayPickerDrag } from "./useTodayPickerDrag";
import { ProjectIcon } from "./ProjectIcon";
import { useState, type CSSProperties, type MutableRefObject } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { TodayPickerDialogProps } from "./todayPickerTypes";
import { probeRender } from "../app/renderProbe";
import type { DialogDraftLink } from "../app/useDialogDraft";
import { todayEntries, todaySourceKey, todayTimerSourceId } from "../app/helpers";
import type { TodayItem } from "../types";
import type { TodayCandidate } from "../todayCandidates";
import { TODAY_ITEM_LIMIT } from "../constants";
import { springSnappy } from "../motion";
import { resolveProjectColorId } from "../projectIdentity";
import { timerRunsTodayItem } from "../timerSource";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";

export function TodayPickerDialog(props: TodayPickerDialogProps) {
  const {
    addTodayPickerQuickWish,
    requestCloseTodayPicker,
    rows,
    saveTodayPickerDraft,
    setTodayPickerFilter,
    setTodayPickerQuickText,
    todayPickerDraftItems,
    todayPickerDragIndex,
    todayPickerFilter,
    todayPickerPills,
    todayPickerQuickProject,
    todayPickerQuickText,
    todayPickerSaving,
    todayPickerVisibleNextSteps,
    todayPickerVisibleWishlist,
    exitProps,
  } = props;

  const drag = useTodayPickerDrag(props);
  const reduced = useReducedMotion();
  const count = todayPickerDraftItems.length;
  const full = count >= TODAY_ITEM_LIMIT;
  const carryStyle = { "--today-picker-carry": drag.carry?.color } as CSSProperties;

  const renderTodayPickerSelectedItem = (item: TodayItem, index: number) => {
    const project = item.projectId ? rows.projectsById.get(item.projectId) : undefined;
    const pickerItemRunning = timerRunsTodayItem(
      todayEntries(todayPickerDraftItems),
      rows.activeTimer,
      todayTimerSourceId(item, index),
      todaySourceKey(item, index),
    );
    return (
      <motion.div
        layout={reduced ? false : "position"}
        layoutDependency={index}
        transition={springSnappy}
        initial={false}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        data-insert={drag.marker(index)}
        className={[
          "todayPickerSlot todayPickerSlot--selected todayPickerRow todayPickerRow--selected",
          todayPickerDragIndex === index ? "todayPickerSlot--dragging" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        data-project-color={
          project ? resolveProjectColorId(project.id, project.colorId) : undefined
        }
        data-today-picker-slot-index={index}
        {...drag.source({ index }, item.text, !todayPickerSaving)}
        key={`today-selected:${todaySourceKey(item, index)}`}
        onKeyDown={(event) => {
          if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
          event.preventDefault();
          rows.moveTodayPickerItem(index, event.key === "ArrowUp" ? index - 1 : index + 1);
        }}
        tabIndex={0}
      >
        <span aria-hidden="true" className="todayPickerSlotIndex">
          {index + 1}
          <span className="todayPickerGrip" />
        </span>
        <div className="todayPickerSlotCopy">
          {project && (
            <span className="todayPickerSlotProject">
              {project?.iconId ? (
                <ProjectIcon iconId={project.iconId} />
              ) : (
                <span aria-hidden="true" className="todayPickerDot" />
              )}
              <span {...tip(project.name, { overflow: true })}>{project.name}</span>
            </span>
          )}
          <strong className="todayPickerSlotTask" {...tip(item.text, { overflow: true })}>
            {item.text}
          </strong>
        </div>
        <button
          aria-label="今日から外す"
          className="todayPickerRemoveButton"
          disabled={todayPickerSaving || pickerItemRunning}
          onClick={() => rows.removeTodayPickerDraftItem(index)}
          onPointerDown={(event) => event.stopPropagation()}
          {...tip(pickerItemRunning ? "タイマーを停止してから外してください" : undefined)}
          type="button"
        >
          <UiIcon name="close" size={16} />
        </button>
      </motion.div>
    );
  };

  const renderTodayPickerCandidate = (candidate: TodayCandidate) => {
    const project = candidate.projectId ? rows.projectsById.get(candidate.projectId) : undefined;
    const selected = rows.todayPickerCandidateSelected(candidate);
    const available = !selected && !full && !todayPickerSaving;
    return (
      <div
        className="todayPickerRow"
        data-project-color={
          project ? resolveProjectColorId(project.id, project.colorId) : "uncategorized"
        }
        key={candidate.key}
        data-chosen={selected}
        {...drag.source({ key: candidate.key }, candidate.text, available)}
        onClick={(event) => {
          if (!available) return;
          // Pointer capture sends clicks to the row. Keyboard clicks bubble from
          // its single native button, which disappears when the item is chosen.
          if (event.detail === 0) {
            const dialog = event.currentTarget.closest(".todayPickerDialog");
            const buttons = Array.from(
              dialog?.querySelectorAll<HTMLButtonElement>(".todayPickerAddButton:enabled") ?? [],
            );
            const index = buttons.findIndex((button) => event.currentTarget.contains(button));
            const next = buttons[index + 1] ?? buttons[index - 1];
            requestAnimationFrame(() => {
              if (!dialog?.isConnected) return;
              if (next?.isConnected && !next.disabled) next.focus();
              else dialog.querySelector<HTMLButtonElement>(".todayPickerConfirmButton")?.focus();
            });
          }
          rows.chooseTodayCandidate(candidate);
        }}
      >
        <div className="todayPickerCopy">
          <span className="todayPickerProject">
            {project?.iconId ? (
              <ProjectIcon iconId={project.iconId} />
            ) : (
              <span aria-hidden="true" className="todayPickerDot" />
            )}
            <span {...tip(project?.name ?? "未分類", { overflow: true })}>
              {project?.name ?? "未分類"}
            </span>
          </span>
          <strong className="todayPickerTask" {...tip(candidate.text, { overflow: true })}>
            {candidate.text}
          </strong>
        </div>
        {selected ? (
          <span className="uiPill uiPill--good todayPickerSelectedStatus">✓ 選択済み</span>
        ) : (
          <button
            className="todayPickerAddButton"
            aria-label="＋ 今日へ"
            aria-description={candidate.text}
            disabled={!available}
            {...tip(full ? "今日の3件は3件埋まっています" : undefined)}
            type="button"
          >
            <UiIcon name="add" size={16} />
            今日へ
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="modalBackdrop" role="presentation" {...exitProps}>
      <div aria-hidden="true" className="modalDragBand" data-tauri-drag-region="" />
      <section
        aria-label="今日やるものを選ぶ"
        aria-modal="true"
        className="dropDialog todayPickerDialog"
        role="dialog"
        tabIndex={-1}
      >
        <div className="todayPickerHead">
          <div className="todayPickerHeadCopy">
            <h2>今日やるものを選ぶ</h2>
          </div>
          <p className="todayPickerIntro">1件から始められます。選べるのは3件まで。</p>
          <button
            aria-label="今日やるものを選ぶを閉じる"
            autoFocus
            className="iconButton"
            disabled={todayPickerSaving}
            onClick={requestCloseTodayPicker}
            {...tip("閉じる")}
            type="button"
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>

        <TodayPickerFilters
          todayPickerFilter={todayPickerFilter}
          todayPickerPills={todayPickerPills}
          setTodayPickerFilter={setTodayPickerFilter}
          projectsById={rows.projectsById}
        />
        <div className="todayPickerBody">
          <section className="todayPickerSourcePane">
            <TodayPickerSources
              todayPickerFilter={todayPickerFilter}
              todayPickerVisibleNextSteps={todayPickerVisibleNextSteps}
              todayPickerVisibleWishlist={todayPickerVisibleWishlist}
              renderRow={renderTodayPickerCandidate}
            />
            <form
              className="todayPickerQuickAdd"
              onSubmit={(event) => {
                event.preventDefault();
                if (todayPickerSaving || !todayPickerQuickText.trim()) return;
                // The submit button becomes disabled as the field clears. Keep
                // typing available and reveal the appended wish in the left pane.
                const form = event.currentTarget;
                form.querySelector("input")?.focus({ preventScroll: true });
                addTodayPickerQuickWish();
                requestAnimationFrame(() => {
                  const source = form.parentElement?.querySelector(".todayPickerSource");
                  source?.scrollTo({ top: source.scrollHeight, behavior: reduced ? "instant" : "smooth" });
                });
              }}
            >
              <input
                autoComplete="off"
                aria-label={
                  todayPickerQuickProject
                    ? `「${todayPickerQuickProject.name}」のやりたいことを追加`
                    : "やりたいことを追加"
                }
                className="todayPickerQuickAddInput"
                disabled={todayPickerSaving}
                maxLength={120}
                onChange={(event) => setTodayPickerQuickText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  if (event.nativeEvent.isComposing || event.keyCode === 229) {
                    event.preventDefault();
                    return;
                  }
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }}
                placeholder={
                  todayPickerQuickProject
                    ? `「${todayPickerQuickProject.name}」にやりたいことを追加`
                    : "やりたいことを入力"
                }
                type="text"
                value={todayPickerQuickText}
              />
              <button
                className="secondaryButton todayPickerQuickAddButton"
                aria-label={full ? "＋ 候補へ" : "＋ 今日へ"}
                disabled={todayPickerSaving || !todayPickerQuickText.trim()}
                type="submit"
              >
                <UiIcon name="add" size={16} />
                {full ? "候補へ" : "今日へ"}
              </button>
            </form>
          </section>

          <section
            className="todayPickerDestination"
            style={carryStyle}
            {...drag.destination}
            data-today-picker-section="selected"
          >
            <div className="todayPickerDestinationHeader">
              <h3>今日の3件</h3>
              <div
                aria-label={`今日の3件 ${todayPickerDraftItems.length}件`}
                className="todayPickerCounter"
              >
                <strong>{todayPickerDraftItems.length} / 3</strong>
              </div>
            </div>
            <div
              aria-label={`今日の3件の選択状況 ${todayPickerDraftItems.length}/3`}
              aria-valuemax={TODAY_ITEM_LIMIT}
              aria-valuemin={0}
              aria-valuenow={todayPickerDraftItems.length}
              className="todayPickerProgress"
              role="progressbar"
            >
              {/* V163-M3: the fill springs to the new count (scaleX, as before, so it rests the same). */}
              <motion.span
                animate={{ scaleX: todayPickerDraftItems.length / TODAY_ITEM_LIMIT }}
                initial={false}
                transition={springSnappy}
              />
            </div>
            <div className="todayPickerSlots">
              {Array.from({ length: TODAY_ITEM_LIMIT }, (_, index) => {
                const item = todayPickerDraftItems[index];
                return item ? (
                  renderTodayPickerSelectedItem(item, index)
                ) : (
                  <div
                    className="todayPickerSlot todayPickerSlot--empty"
                    data-today-picker-slot-index={index}
                    key={`empty:${index}`}
                    data-insert={drag.marker(index)}
                  >
                    <span className="todayPickerSlotIndex">{index + 1}</span>
                    <span className="todayPickerSlotEmptyLabel">
                      {drag.marker(index) === "fill"
                        ? "ここに追加"
                        : index === 0
                          ? "候補を選んで追加"
                          : "空けておいても大丈夫です"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="todayPickerFooter">
          <span className="todayPickerSummary">
            {full
              ? "3件選びました。外すと別の候補を選べます。"
              : count
                ? "あと" + (TODAY_ITEM_LIMIT - count) + "件選べます。"
                : "選んだ内容は「決定」で反映されます。"}
          </span>
          <div className="dialogActions formDialogActions">
            <button
              className="primaryButton todayPickerConfirmButton"
              disabled={todayPickerSaving}
              onClick={() => void saveTodayPickerDraft()}
              type="button"
            >
              {todayPickerSaving ? "保存中…" : "決定"}
            </button>
            <button
              className="dangerButton todayPickerCancelButton"
              disabled={todayPickerSaving}
              onClick={requestCloseTodayPicker}
              type="button"
            >
              キャンセル
            </button>
          </div>
        </div>
      </section>
      {createPortal(
        <div
          aria-hidden="true"
          className="todayPickerPreview"
          ref={drag.preview}
          style={carryStyle}
        >
          {drag.carry?.text}
        </div>,
        document.body,
      )}
    </div>
  );
}

// V170 A7: the quick-add line of the Picker keeps what is typed. App's code that reads or clears it
// (opening, closing, the "discard?" check, adding the wish) goes through quickTextLiveRef, so
// typing no longer re-renders App. Everything else in the Picker is unchanged.
export type TodayPickerHostProps = Omit<
  TodayPickerDialogProps,
  "todayPickerQuickText" | "setTodayPickerQuickText"
> & {
  quickTextLiveRef: MutableRefObject<DialogDraftLink<string> | null>;
};

export function TodayPickerHost({ quickTextLiveRef, ...rest }: TodayPickerHostProps) {
  probeRender("TodayPickerHost");
  const [todayPickerQuickText, setTodayPickerQuickText] = useState("");
  quickTextLiveRef.current = { get: () => todayPickerQuickText, update: setTodayPickerQuickText };
  return (
    <TodayPickerDialog
      {...rest}
      setTodayPickerQuickText={setTodayPickerQuickText}
      todayPickerQuickText={todayPickerQuickText}
    />
  );
}
