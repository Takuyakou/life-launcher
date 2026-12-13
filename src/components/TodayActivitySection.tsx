import type { KeyboardEvent, MouseEvent } from "react";
import type { LauncherProject, SessionEntryRow } from "../types";
import { ProjectIdentity } from "./ProjectIdentity";

// V165 PR 2.5: "今日やったこと" — the sessions the timer recorded today. It used to be a collapsible
// band on the main screen; it now lives in the Records "ふりかえり" tab and is always open there, so
// the list is visible as soon as the tab opens.
// V165 PR 2.6: every row uses the same two paths as the "すべての記録" tab: a plain click (or Enter)
// opens the edit dialog, and the row end "⋯" / right click / Shift+F10 open only the menu.

type TodayActivitySectionProps = {
  count: number;
  entries: SessionEntryRow[];
  projects: LauncherProject[];
  onOpenSessionEdit: (session: SessionEntryRow) => void;
  onOpenSessionMenu: (session: SessionEntryRow, x: number, y: number, opener: HTMLElement) => void;
};

export function TodayActivitySection({
  count,
  entries,
  projects,
  onOpenSessionEdit,
  onOpenSessionMenu,
}: TodayActivitySectionProps) {
  const openMenuFromKeyboard = (event: KeyboardEvent<HTMLElement>, session: SessionEntryRow) => {
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    onOpenSessionMenu(session, rect.left, rect.bottom + 4, event.currentTarget);
  };

  const openMenuFromPointer = (event: MouseEvent<HTMLElement>, session: SessionEntryRow) => {
    event.preventDefault();
    onOpenSessionMenu(session, event.clientX, event.clientY, event.currentTarget);
  };

  return (
    <section aria-label="今日やったこと" className="recordsSection todayActivitySection">
      <div className="sectionHeading">
        <h2>今日やったこと</h2>
        <span>{count}件</span>
      </div>
      <p className="todayActivitySummaryLine">
        <span>タイマーで実行した内容</span>
        <span className="uiPill uiPill--good todayActivityAutoBadge">自動</span>
      </p>

      {count > 0 ? (
        <div className="recordsAccordionList todayActivityList">
          {entries.map((session) => {
            const project = session.projectId
              ? projects.find((item) => item.id === session.projectId)
              : undefined;
            return (
              <div
                aria-label={`${session.startedAt} ${session.label} ${session.minutes}分を編集`}
                className="todayActivityRow"
                key={session.rowKey}
                onClick={() => onOpenSessionEdit(session)}
                onContextMenu={(event) => openMenuFromPointer(event, session)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onOpenSessionEdit(session);
                    return;
                  }
                  openMenuFromKeyboard(event, session);
                }}
                tabIndex={0}
              >
                <div className="todayActivityIdentity">
                  {project ? (
                    <ProjectIdentity
                      colorId={project.colorId}
                      iconId={project.iconId}
                      compact
                      name={session.label || project.name}
                      projectId={project.id}
                    />
                  ) : (
                    <>
                      <span aria-hidden="true" className="todayActivityDot" />
                      <span>{session.label || "記録"}</span>
                    </>
                  )}
                </div>
                <span className="todayActivityStartedAt">{session.startedAt}</span>
                <strong>{session.minutes}分</strong>
                <button
                  aria-label={`${session.date} ${session.label}の操作`}
                  className="sourceRowMenu todayActivityMenuButton"
                  onClick={(event) => {
                    // The menu only: without this the row click would open the edit dialog too.
                    event.stopPropagation();
                    const rect = event.currentTarget.getBoundingClientRect();
                    onOpenSessionMenu(session, rect.left, rect.bottom, event.currentTarget);
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  type="button"
                >
                  ⋯
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="quietText">今日はまだ実行記録がありません。</p>
      )}
    </section>
  );
}
