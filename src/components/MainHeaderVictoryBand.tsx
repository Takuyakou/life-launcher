import type {
  Dispatch,
  KeyboardEvent,
  MutableRefObject,
  RefObject,
  SetStateAction,
} from "react";
import type { CompletionFeedback } from "../app/dashboardTypes";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";
import { probeRender } from "../app/renderProbe";

export type MainHeaderVictoryBandProps = {
  controls: React.ReactNode;
  actions: {
    applyVictorySuggestion: (text: string) => void;
    clearVictoryAutoFocus: (event: { currentTarget: HTMLElement }) => void;
    enterVictoryEditing: () => void;
    handleVictoryKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
    leaveVictoryEditing: () => void;
    removeVictorySuggestion: (text: string) => void;
    toggleVictoryDone: () => void;
    updateVictoryText: (text: string) => Promise<boolean>;
  };
  completionFeedback: CompletionFeedback | null;
  dateMain: string;
  dateWeekday: string;
  done: boolean;
  editing: boolean;
  refs: {
    input: RefObject<HTMLInputElement>;
    navigation: RefObject<HTMLButtonElement>;
    save: MutableRefObject<Promise<boolean> | null>;
    suggestions: RefObject<HTMLDivElement>;
  };
  setEditing: Dispatch<SetStateAction<boolean>>;
  suggestions: string[];
  text: string;
  /** The stored text, untrimmed (`config.today.victory.text`). */
  value: string;
};

export function MainHeaderVictoryBand({
  controls,
  actions,
  completionFeedback,
  dateMain,
  dateWeekday,
  done,
  editing,
  refs,
  setEditing,
  suggestions,
  text,
  value,
}: MainHeaderVictoryBandProps) {
  probeRender("MainHeaderVictoryBand");
  const {
    applyVictorySuggestion,
    clearVictoryAutoFocus,
    enterVictoryEditing,
    handleVictoryKeyDown,
    leaveVictoryEditing,
    removeVictorySuggestion,
    toggleVictoryDone,
    updateVictoryText,
  } = actions;
  // Leaving the chips for anything outside the row ends editing (the input and the chips keep it).
  const leaveSuggestionsOnBlur = (next: EventTarget | null) => {
    if (
      next instanceof Node &&
      (next === refs.input.current || refs.suggestions.current?.contains(next))
    ) {
      return;
    }
    setEditing(false);
  };
  const leaveOnEscape = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    leaveVictoryEditing();
  };
  return (
    <div className="mainHeaderRow">
      <div className="mainHeaderDate">
        <span className="mainDateText">{dateMain}</span>
        <span className="mainDateWeekday">{dateWeekday}</span>
      </div>
      <div className="victoryBarWrap">
        <section
          className={[
            "victoryBar",
            done ? "victoryBar--done" : "",
            editing ? "" : text ? "victoryBar--set" : "victoryBar--empty",
            completionFeedback?.kind === "victory" ? "victoryBar--reward" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-label="今日の勝利条件"
        >
          {completionFeedback?.kind === "victory" && (
            <span aria-hidden="true" className="victoryRewardSweep" />
          )}
          <span className="victoryIcon" aria-hidden="true">
            <UiIcon name="flag" size={16} />
          </span>
          <div className="victoryContent">
            {editing ? (
              <>
                <input autoComplete="off"
                  aria-label="今日の勝利条件"
                  className="victoryInput"
                  maxLength={90}
                  onBlur={(event) => {
                    const next = event.relatedTarget;
                    if (next instanceof Node && refs.suggestions.current?.contains(next)) {
                      return;
                    }
                    setEditing(false);
                  }}
                  onChange={(event) => {
                    refs.save.current = updateVictoryText(event.target.value);
                  }}
                  onKeyDown={handleVictoryKeyDown}
                  placeholder="今日はこれができれば勝ち"
                  ref={refs.input}
                  value={value}
                />
              </>
            ) : (
              <button
                aria-label="今日の勝利条件を編集"
                {...tip(text ? "今日の勝利条件を編集" : undefined)}
                className={
                  done
                    ? "victoryTextButton victoryTextButton--done"
                    : text
                      ? "victoryTextButton"
                      : "victoryTextButton victoryTextButton--empty"
                }
                onBlur={clearVictoryAutoFocus}
                onClick={enterVictoryEditing}
                onKeyDown={clearVictoryAutoFocus}
                ref={refs.navigation}
                type="button"
              >
                {text ? (
                  <>
                    <span {...tip(text, { overflow: true })}>{text}</span>
                    <UiIcon name="edit" size={16} />
                  </>
                ) : "今日の勝利条件を決める"}
              </button>
            )}
          </div>
          {text && (
            <label className="victoryToggle" {...tip(done ? "達成を取り消す" : "勝利条件を達成")}>
              <input
                aria-label="勝利条件を達成"
                checked={done}
                className="check victoryCheck"
                // Keep the target still until click. Blurring the editor shrinks the row.
                onMouseDown={editing ? event => event.preventDefault() : undefined}
                onChange={event => {
                  if (editing) event.currentTarget.focus({ preventScroll: true });
                  toggleVictoryDone();
                }}
                type="checkbox"
              />
              <span className="victoryTick" aria-hidden="true"><UiIcon name="check" size={12} /></span>
              {done ? (
                <span
                  className={completionFeedback?.kind === "victory" ? "victoryBadge victoryBadge--reward" : "victoryBadge"}
                  role={completionFeedback?.kind === "victory" ? "status" : undefined}
                >
                  達成済み
                </span>
              ) : "達成"}
            </label>
          )}
        </section>
        {editing && !text && suggestions.length > 0 && (
          <div
            className="victorySuggestions"
            aria-label="勝利条件の候補"
            ref={refs.suggestions}
          >
            {suggestions.map((suggestion) => (
              // V170 X2: one pill holding the suggestion and its ×, which slides in on hover or focus.
              <span className="victorySuggestion" key={suggestion}>
                <button
                  aria-keyshortcuts="Delete"
                  className="suggestionChip"
                  onBlur={(event) => leaveSuggestionsOnBlur(event.relatedTarget)}
                  onClick={() => applyVictorySuggestion(suggestion)}
                  onKeyDown={(event) => {
                    if (event.key === "Delete") {
                      event.preventDefault();
                      event.stopPropagation();
                      removeVictorySuggestion(suggestion);
                      return;
                    }
                    leaveOnEscape(event);
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  type="button"
                >
                  {suggestion}
                </button>
                {/* Out of the Tab order: on the keyboard, Delete on the chip removes it. */}
                <button
                  aria-label={`「${suggestion}」を候補から消す`}
                  className="victorySuggestionRemove"
                  onBlur={(event) => leaveSuggestionsOnBlur(event.relatedTarget)}
                  onClick={() => removeVictorySuggestion(suggestion)}
                  onKeyDown={leaveOnEscape}
                  onMouseDown={(event) => event.preventDefault()}
                  tabIndex={-1}
                  type="button"
                  {...tip("候補から消す")}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
      {controls}
    </div>
  );
}
