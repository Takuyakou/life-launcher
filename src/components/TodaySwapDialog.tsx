import { AnimatePresence } from "motion/react";
import type { SwapChoice } from "../todaySwap";
import type { TodayItem } from "../types";
import { ExitPresence } from "./ExitPresence";
import { ProjectIdentity } from "./ProjectIdentity";
import { UiIcon } from "./UiIcon";

type Props = {
  choice: SwapChoice | null;
  busy: boolean;
  close: () => void;
  select: (slot: number) => void;
};

export function TodaySwapDialog({ choice, busy, close, select }: Props) {
  function row(item: Pick<TodayItem, "projectId" | "text">) {
    const project = choice?.opened.projects.find((p) => p.id === item.projectId);
    return (
      <span className="swapLabel">
        {project && <ProjectIdentity projectId={project.id} name={project.name}
          colorId={project.colorId} iconId={project.iconId} compact />}
        <strong>{item.text}</strong>
      </span>
    );
  }

  return (
    <AnimatePresence initial={false}>
      {choice && (
        <ExitPresence key="today-swap">
          {(_exiting, props) => (
            <div className="modalBackdrop swapBackdrop" role="presentation" {...props}>
              <section className="dropDialog swapDialog app-scrollbar" role="dialog"
                aria-labelledby="swapTitle" aria-modal="true" aria-busy={busy} tabIndex={-1}>
                <div className="modalTitleRow">
                  <h2 id="swapTitle">今日の3件を入れ替える</h2>
                  <button className="iconButton" type="button" aria-label="入れ替えを閉じる"
                    disabled={busy} onClick={close}><UiIcon name="close" size={16} /></button>
                </div>
                <div className="swapIncoming">{row(choice.incoming)}</div>
                <strong className="swapPrompt">代わりに今日から外す一手を選択</strong>
                {choice.slots.map((slot) => (
                  <button className="swapRow" type="button" key={slot}
                    onClick={() => select(slot)} disabled={busy}>
                    {row(choice.opened.today.items[slot]!)}
                    <span className="swapAction">入れ替える</span>
                  </button>
                ))}
                <div className="swapFooter">
                  <small>完了済み・実行中の一手は残ります。</small>
                  <button className="secondaryButton" data-initial-focus="" type="button"
                    onClick={close} disabled={busy}>キャンセル</button>
                </div>
              </section>
            </div>
          )}
        </ExitPresence>
      )}
    </AnimatePresence>
  );
}
