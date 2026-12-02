import type { LauncherProject, SessionEntryRow } from "../types";
import { ProjectIdentity } from "./ProjectIdentity";

// V165 PR 2.5: "今日やったこと" — the sessions the timer recorded today. It used to be a collapsible
// band on the main screen; it now lives in the Records "ふりかえり" tab and is always open there, so
// the list is visible as soon as the tab opens.

type TodayActivitySectionProps = {
  count: number;
  entries: SessionEntryRow[];
  projects: LauncherProject[];
};

export function TodayActivitySection({ count, entries, projects }: TodayActivitySectionProps) {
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
              <div className="todayActivityRow" key={session.rowKey}>
                <div className="todayActivityIdentity">
                  {project ? (
                    <ProjectIdentity
                      colorId={project.colorId}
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
