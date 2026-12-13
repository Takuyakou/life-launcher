import { useRef, type KeyboardEvent } from "react";
import {
  applyExample,
  firstRunExamples,
  type FirstRunDraft,
  type FirstRunExample,
} from "../firstRun";
import { tip } from "../tooltip/tooltip";
import { CopyButton } from "./CopyButton";
import { ProjectIcon } from "./ProjectIcon";
import { Landscape } from "./Scenery";
import { UiIcon } from "./UiIcon";

type FirstRunBandProps = {
  draft: FirstRunDraft;
  setDraft: (draft: FirstRunDraft) => void;
  shortTimerMinutes: number;
  saving: boolean;
  onSubmit: (draft: FirstRunDraft, start: boolean) => Promise<void>;
  onOpenImport: () => void;
  onCopyPrompt: () => Promise<void>;
};

export function FirstRunBand({
  draft,
  setDraft,
  shortTimerMinutes: minutes,
  saving,
  onSubmit,
  onOpenImport,
  onCopyPrompt,
}: FirstRunBandProps) {
  const { projectName: project, stepText: step } = draft;
  const filled = Boolean(project.trim() && step.trim());
  const current = filled ? 3 : project.trim() ? 2 : 1;
  const stepInput = useRef<HTMLInputElement>(null);
  const pick = (example: FirstRunExample) => {
    const next = applyExample(draft, example);
    setDraft(next);
    requestAnimationFrame(() => {
      stepInput.current?.focus({ preventScroll: true });
      if (next.stepText === example.stepText) stepInput.current?.select();
    });
  };
  const act = (start: boolean) => {
    if (saving || (start && !filled)) return;
    void onSubmit({ ...draft, projectName: project.trim(), stepText: step.trim() }, start);
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key !== "Enter" ||
      event.nativeEvent.isComposing ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    if (event.currentTarget === stepInput.current) act(true);
    else if (project.trim()) stepInput.current?.focus();
  };
  return (
    <section className="firstRunPage" aria-labelledby="first-run-title">
      <Landscape />
      <div className="firstRunBand">
        <header className="firstRunHero">
          <h1 id="first-run-title">まず、1つだけ始めましょう</h1>
          <p>予定は立てません。まずは{minutes}分だけ。あとから全部変えられます。</p>
        </header>
        <div className="firstRunField" data-current={current === 1}>
          <label className="firstRunFieldLabel" htmlFor="first-run-project">
            <span className="firstRunStepNumber" aria-hidden="true">
              1
            </span>
            続けたいこと
          </label>
          <input
            className="textInput firstRunInput"
            id="first-run-project"
            autoFocus={!project.trim()}
            disabled={saving}
            autoComplete="off"
            maxLength={48}
            placeholder="例：英語"
            value={project}
            onKeyDown={key}
            onChange={(e) => setDraft({ projectName: e.target.value, stepText: step })}
          />
          <div className="firstRunExamples">
            <span>たとえば</span>
            {firstRunExamples.map((example) => (
              <button
                key={example.projectName}
                className="firstRunExample"
                type="button"
                data-project-color={example.colorId}
                aria-pressed={example === draft.example}
                disabled={saving}
                onClick={() => pick(example)}
              >
                <ProjectIcon iconId={example.iconId} />
                {example.projectName}
              </button>
            ))}
          </div>
        </div>
        <div className="firstRunField" data-current={current === 2}>
          <label className="firstRunFieldLabel" htmlFor="first-run-step">
            <span className="firstRunStepNumber" aria-hidden="true">
              2
            </span>
            最初の一手
          </label>
          <input
            className="textInput firstRunInput"
            ref={stepInput}
            autoFocus={Boolean(project.trim())}
            id="first-run-step"
            autoComplete="off"
            maxLength={120}
            placeholder="例：英語の動画を1本見る"
            value={step}
            disabled={saving || !project.trim()}
            onKeyDown={key}
            onChange={(e) => setDraft({ ...draft, stepText: e.target.value })}
            aria-describedby="first-run-hint"
          />
          <span id="first-run-hint" className="firstRunHint">
            {filled
              ? "「今日の3件」にも入ります。あとから書き換えられます。"
              : "今すぐできることを「〜する」の形で。迷ったら小さく。"}
          </span>
        </div>
        <div className="firstRunField" data-current={current === 3}>
          <span className="firstRunFieldLabel">
            <span className="firstRunStepNumber" aria-hidden="true">
              3
            </span>
            始める
          </span>
          <div className="firstRunStartActions">
            <button
              disabled={!filled || saving}
              className="doNowStartPrimary"
              aria-label={`短時間タイマー${minutes}分で始める`}
              {...tip(filled ? undefined : "続けたいことと最初の一手を入れると始められます")}
              onClick={() => act(true)}
            >
              <span className="timerStartDuration">{minutes}分で始める</span>
              <span aria-hidden="true" className="timerStartHoverGlyph">
                <UiIcon name="play" size={16} />
              </span>
            </button>
            <button
              disabled={saving}
              className="mainActionButton mainActionButton--neutral"
              onClick={() => act(false)}
              {...tip(
                filled
                  ? "今日の3件に入れて、タイマーはあとで開始します"
                  : "空のホームから入力を再開できます",
              )}
            >
              {filled ? "保存してあとで始める" : "あとで始める"}
            </button>
          </div>
        </div>
        <div className="firstRunImport">
          <span>やりたいことがたくさんある人は</span>
          <div className="firstRunImportActions">
            <CopyButton label="AIに渡す文をコピー" onCopy={onCopyPrompt} />
            <button className="firstRunImportOpen" disabled={saving} onClick={onOpenImport}>
              まとめて取り込む
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
