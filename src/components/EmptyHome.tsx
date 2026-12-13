import { useState } from "react";
import { homeExamples, type FirstRunExample } from "../firstRun";
import { ProjectIcon } from "./ProjectIcon";
import { Landscape } from "./Scenery";
import { UiIcon } from "./UiIcon";

export function EmptyHomeCard({
  hasDraft,
  onOpen,
  onImport,
  examplesVisible,
}: {
  hasDraft: boolean;
  onOpen: () => void;
  onImport: (opener: HTMLElement) => void;
  examplesVisible: boolean;
}) {
  return (
    <div className="emptyHomeCard">
      <Landscape />
      <h2 id="do-now-title">何から始めますか？</h2>
      <p>
        {examplesVisible ? "下の例からも一手を選べます。" : "今できることをひとつ決めましょう。"}
      </p>
      <div className="emptyHomeActions">
        <button className="mainActionButton mainActionButton--gold" onClick={onOpen} type="button">
          <UiIcon name="add" size={16} />
          {hasDraft ? "入力を続ける" : "一手を決める"}
        </button>
        <button
          className="mainActionButton mainActionButton--neutral"
          onClick={(event) => onImport(event.currentTarget)}
          type="button"
        >
          <UiIcon name="download" size={16} />
          まとめて取り込む
        </button>
      </div>
    </div>
  );
}

export function EmptyToday() {
  return (
    <div className="emptyHomeToday">
      <svg
        width="126"
        height="56"
        viewBox="0 0 126 56"
        aria-hidden="true"
        fill="none"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          stroke="#887658"
          d="M7 48h112m-99 0 22-24 8 9m-13 15 32-33 33 33m-9-9 6-6 14 15M55 30l8-2 7 5 6-5 8 2"
        />
        <path stroke="#f7c96a" d="M69 15V2l15 4-15 5" fill="#f7c96a33" />
        <circle cx="32" cy="12" r="5" fill="#f7c96a" />
      </svg>
      <strong>今日は、ひとつから。</strong>
      <span>最初の一手がここに入ります。</span>
    </div>
  );
}

const pageSize = 3;

export function FirstStepExamples({ onChoose }: { onChoose: (example: FirstRunExample) => void }) {
  const [from, setFrom] = useState(0);
  const examples = homeExamples.concat(homeExamples).slice(from, from + pageSize);
  return (
    <section className="stepExamples" aria-label="一手の例">
      <div className="stepExampleHeader">
        <h2>一手の例</h2>
        <span>選んでから書き換えられます</span>
        <button type="button" onClick={() => setFrom((i) => (i + pageSize) % homeExamples.length)}>
          <UiIcon name="refresh" size={16} />
          他の例を見る
        </button>
      </div>
      <div aria-live="polite">
        {examples.map((example) => (
          <button
            type="button"
            key={example.projectName}
            className="stepExample"
            data-project-color={example.colorId}
            onClick={() => onChoose(example)}
          >
            <span className="stepExampleIcon">
              <ProjectIcon iconId={example.iconId} />
            </span>
            <strong>{example.projectName}</strong>
            <span>{example.stepText}</span>
            <span className="stepExampleUse">この例を使う</span>
          </button>
        ))}
      </div>
    </section>
  );
}
