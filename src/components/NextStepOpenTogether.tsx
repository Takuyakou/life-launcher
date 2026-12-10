import type { Dispatch, ReactNode, SetStateAction } from "react";
import { AnimatePresence } from "motion/react";
import type { LauncherButton, OverlayPage } from "../types";
import type { InstructionChoice } from "../app/dashboardTypes";
import { InstructionPicker } from "../InstructionPicker";
import { StartEnvironmentPicker } from "../StartEnvironmentPicker";
import { UiIcon } from "./UiIcon";
import { ExitPresence } from "./ExitPresence";
import { tip } from "../tooltip/tooltip";

// V170 X3: 「始めると一緒に開く」 (the buttons and the instruction a Next Step opens), moved out of
// NextStepEditDialog unchanged so the Project edit dialog can show the same chips and pickers.

export type NextStepOpenTogetherValue = {
  buttonIds: string[];
  instructionPath: string;
  instructionOpenOnStart: boolean;
};

export type NextStepOpenTogetherPicker = "buttons" | "instructions" | null;

export type NextStepOpenTogetherProps = {
  /** "label": the small label used inside the existing Next Step editor; "h3": a form section. */
  heading: "label" | "h3";
  value: NextStepOpenTogetherValue;
  onChange: (next: NextStepOpenTogetherValue) => void;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
  picker: NextStepOpenTogetherPicker;
  setPicker: Dispatch<SetStateAction<NextStepOpenTogetherPicker>>;
  /** True when the chosen instruction is the saved one and it could not be found. */
  instructionPathMissing: boolean;
  buttonsById: Map<string, LauncherButton>;
  missingButtonIds: Set<string>;
  projectSelectableButtons: LauncherButton[];
  overlayPages: OverlayPage[];
  instructionChoices: InstructionChoice[];
  instructionChoicesError: string | null;
  instructionChoicesLoading: boolean;
  refreshInstructionChoices: () => void;
  renderButtonIcon: (button: LauncherButton, className: string) => ReactNode;
};

export function NextStepOpenTogether({
  heading,
  value,
  onChange,
  menuOpen,
  setMenuOpen,
  picker,
  setPicker,
  instructionPathMissing,
  buttonsById,
  missingButtonIds,
  projectSelectableButtons,
  overlayPages,
  instructionChoices,
  instructionChoicesError,
  instructionChoicesLoading,
  refreshInstructionChoices,
  renderButtonIcon,
}: NextStepOpenTogetherProps) {
  const instructionLabel = value.instructionPath
    ? (instructionChoices.find((choice) => choice.path === value.instructionPath)?.label ??
      "現在の設定")
    : "";
  return (
    <section className="nextStepOpenTogether">
      {heading === "label" ? (
        <span className="nextStepEditSectionLabel">始めると一緒に開く</span>
      ) : (
        <h3 className="formSectionHeading">始めると一緒に開く</h3>
      )}
      <div className="nextStepOpenChips">
        {value.buttonIds.map((buttonId) => {
          const button = buttonsById.get(buttonId);
          const label = button?.label ?? "登録が見つかりません";
          const buttonMissing = Boolean(button && missingButtonIds.has(button.id));
          return (
            <span
              className={
                buttonMissing ? "nextStepOpenChip nextStepOpenChip--missing" : "nextStepOpenChip"
              }
              key={`button:${buttonId}`}
            >
              {button ? (
                renderButtonIcon(button, "nextStepOpenChipIcon")
              ) : (
                <span aria-hidden="true" className="nextStepOpenChipIcon">
                  ?
                </span>
              )}
              <span className="nextStepOpenChipLabel" {...tip(label, { overflow: true })}>
                {label}
              </span>
              {buttonMissing && (
                <span className="uiPill nextStepOpenChipMissing">見つかりません</span>
              )}
              <button
                aria-label={`${label}を外す`}
                className="nextStepOpenChipRemove"
                onClick={() =>
                  onChange({
                    ...value,
                    buttonIds: value.buttonIds.filter((candidate) => candidate !== buttonId),
                  })
                }
                type="button"
              >
                <UiIcon name="close" size={12} />
              </button>
            </span>
          );
        })}
        {value.instructionPath
          ? (() => {
              const instructionMissing = instructionPathMissing;
              return (
                <span
                  className={
                    instructionMissing
                      ? "nextStepOpenChip nextStepOpenChip--missing"
                      : "nextStepOpenChip"
                  }
                >
                  <UiIcon name="fileText" size={16} />
                  <span
                    className="nextStepOpenChipLabel"
                    {...tip(instructionLabel, { overflow: true })}
                  >
                    {instructionLabel}
                  </span>
                  {instructionMissing && (
                    <span className="uiPill nextStepOpenChipMissing">見つかりません</span>
                  )}
                  <button
                    aria-label={`${instructionLabel}を外す`}
                    className="nextStepOpenChipRemove"
                    onClick={() =>
                      onChange({
                        ...value,
                        instructionPath: "",
                        instructionOpenOnStart: false,
                      })
                    }
                    type="button"
                  >
                    <UiIcon name="close" size={12} />
                  </button>
                </span>
              );
            })()
          : null}
        <button
          aria-expanded={menuOpen}
          className="nextStepOpenChipAdd"
          onClick={() => setMenuOpen((current) => !current)}
          type="button"
        >
          ＋ ボタン・手順書を足す
        </button>
      </div>
      <AnimatePresence initial={false}>
        {menuOpen && (
          <ExitPresence key="next-step-open-menu">
            {(_exiting, exitProps) => (
              <div aria-label="足す物" className="nextStepOpenMenu" role="menu" {...exitProps}>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setPicker("buttons");
                  }}
                  role="menuitem"
                  type="button"
                >
                  ボタンを選ぶ
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setPicker("instructions");
                  }}
                  role="menuitem"
                  type="button"
                >
                  手順書を選ぶ
                </button>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <label className="projectWeeklyFocusToggle projectInstructionStartToggle">
        <input
          checked={value.instructionOpenOnStart}
          disabled={!value.instructionPath}
          onChange={(event) =>
            onChange({
              ...value,
              instructionOpenOnStart: event.target.checked,
            })
          }
          type="checkbox"
        />
        <span>開始時に手順書を開く</span>
      </label>
      <StartEnvironmentPicker
        buttons={projectSelectableButtons}
        chrome="chips"
        onChange={(buttonIds) => onChange({ ...value, buttonIds })}
        onOpenChange={(open) => {
          setPicker(open ? "buttons" : null);
          if (!open) {
            window.requestAnimationFrame(() =>
              document.querySelector<HTMLButtonElement>(".nextStepOpenChipAdd")?.focus(),
            );
          }
        }}
        open={picker === "buttons"}
        overlayPages={overlayPages}
        renderIcon={renderButtonIcon}
        selectedIds={value.buttonIds}
      />
      <InstructionPicker
        choices={instructionChoices}
        chrome="chips"
        error={instructionChoicesError}
        loading={instructionChoicesLoading}
        onChange={(instructionPath) =>
          onChange({
            ...value,
            instructionPath,
            instructionOpenOnStart: instructionPath
              ? value.instructionPath
                ? value.instructionOpenOnStart
                : true
              : false,
          })
        }
        onOpenChange={(open) => {
          setPicker(open ? "instructions" : null);
          if (!open) {
            window.requestAnimationFrame(() =>
              document.querySelector<HTMLButtonElement>(".nextStepOpenChipAdd")?.focus(),
            );
          }
        }}
        onRetry={() => void refreshInstructionChoices()}
        open={picker === "instructions"}
        selectedPath={value.instructionPath}
      />
    </section>
  );
}
