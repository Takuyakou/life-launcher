import { RecordLandscape } from "./components/Scenery";
import { formatDuration } from "./weeklyPlanning";
import { useRef, useState, type KeyboardEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { springSnappy } from "./motion";
import { ProjectIdentity } from "./components/ProjectIdentity";
import { TodayActivitySection } from "./components/TodayActivitySection";
import { UiIcon } from "./components/UiIcon";
import { EmptyHint } from "./components/EmptyState";
import { WeeklyPlanning } from "./components/WeeklyPlanning";
import type {
  AppConfig,
  LauncherProject,
  NotesHistoryResponse,
  SessionEntryRow,
  SessionEntriesResponse,
  SessionSummaryResponse,
  WeeklyReviewResponse,
} from "./types";
import { tip } from "./tooltip/tooltip";
import { localDayKey } from "./localDay";

/** 完了した日。日の区切りで出す(朝早い完了が UTC の前の日にならない)。読めない時だけ頭の 10 文字。 */
function completionDay(completedAt: string, dayStartHour: number): string {
  const date = new Date(completedAt);
  return Number.isNaN(date.getTime()) ? completedAt.slice(0, 10) : localDayKey(date, dayStartHour);
}

type RecordsTab = "review" | "planning" | "all";
type RecordsDateScope = "today" | "week" | "all";

type RecordsViewProps = {
  onCopyActivity: () => void;
  copyingActivity: boolean;
  config: AppConfig;
  sessionSummary: SessionSummaryResponse | null;
  reviewFailed: boolean;
  weeklyReview: WeeklyReviewResponse | null;
  staleNextStepProjects: LauncherProject[];
  staleNextStepDays: Map<string, number>;
  filteredSessions: SessionEntriesResponse | null;
  weekSessions: SessionEntryRow[];
  allSessions: SessionEntryRow[];
  /** V165 PR 2.5: the sessions the timer recorded today ("今日やったこと"). */
  todayActivityCount: number;
  todayActivityEntries: SessionEntryRow[];
  notesHistory: NotesHistoryResponse | null;
  sessionSearch: string;
  sessionProjectFilter: string;
  sessionDateScope: RecordsDateScope;
  onSearchChange: (value: string) => void;
  onProjectFilterChange: (value: string) => void;
  onDateScopeChange: (value: RecordsDateScope) => void;
  onWeeklyFocusChange: (projectId: string, checked: boolean) => void;
  /** P10-05: "書き直す" opens the Next Step editor, not the Project editor. */
  onRewriteNextStep: (project: LauncherProject) => void;
  onMarkReviewed: (projectId: string) => void;
  reviewingProjectId?: string | null;
  onOpenImport: () => void;
  onDone: () => void;
  onCopyError: () => void;
  onAddSession: () => void;
  onOpenSessionEdit: (session: SessionEntryRow) => void;
  onOpenSessionMenu: (session: SessionEntryRow, x: number, y: number, opener: HTMLElement) => void;
  onHistoryNoteChange: (date: string, index: number, value: string) => void;
  onHistoryNoteBlur: (date: string) => void;
};

const HISTORY_PAGE_SIZE = 5;

function projectRowKey(projectId: string | null | undefined, label: string) {
  return projectId || `label:${label}`;
}

function sessionsForProject(
  sessions: SessionEntryRow[],
  projectId: string | null | undefined,
  label: string,
) {
  return sessions.filter((session) =>
    projectId ? session.projectId === projectId : !session.projectId && session.label === label,
  );
}

function actionSnapshot(session: SessionEntryRow) {
  return session.note.trim() || "実行内容の記録なし";
}

function threeNotes(items: string[]) {
  return Array.from({ length: 3 }, (_, index) => items[index] ?? "");
}

function recordDate(date: string, year = false) {
  const day = new Date(date + "T00:00:00");
  return Number.isNaN(day.getTime())
    ? date
    : day.toLocaleDateString("ja-JP", {
        year: year ? "numeric" : undefined,
        month: "long",
        day: "numeric",
        weekday: "short",
      });
}

function minutesOf(entries: SessionEntryRow[]) {
  return entries.reduce((sum, session) => sum + session.minutes, 0);
}

export function RecordsView({
  onCopyActivity,
  copyingActivity,
  config,
  sessionSummary,
  weeklyReview,
  reviewFailed,
  staleNextStepProjects,
  staleNextStepDays,
  filteredSessions,
  weekSessions,
  allSessions,
  todayActivityCount,
  todayActivityEntries,
  notesHistory,
  sessionSearch,
  sessionProjectFilter,
  sessionDateScope,
  onSearchChange,
  onProjectFilterChange,
  onDateScopeChange,
  onWeeklyFocusChange,
  onRewriteNextStep,
  onMarkReviewed,
  reviewingProjectId = null,
  onOpenImport,
  onDone,
  onCopyError,
  onAddSession,
  onOpenSessionEdit,
  onOpenSessionMenu,
  onHistoryNoteChange,
  onHistoryNoteBlur,
}: RecordsViewProps) {
  const reducedMotion = useReducedMotion();
  const [tab, setTab] = useState<RecordsTab>("review");
  const [weeklyExpanded, setWeeklyExpanded] = useState<Record<string, boolean>>({});
  const [cumulativeExpanded, setCumulativeExpanded] = useState<Record<string, boolean>>({});
  const [cumulativePages, setCumulativePages] = useState<Record<string, number>>({});
  const [olderNotesOpen, setOlderNotesOpen] = useState(false);

  const allTab = useRef<HTMLButtonElement>(null);
  const [cumulative, setCumulative] = useState(false);
  const projects = cumulative ? sessionSummary?.allTimeProjects : sessionSummary?.projects;
  const expandedRows = cumulative ? cumulativeExpanded : weeklyExpanded;
  const setExpandedRows = cumulative ? setCumulativeExpanded : setWeeklyExpanded;
  const date = sessionSummary?.date ?? config.today.date;
  const empty =
    sessionSummary &&
    !sessionSummary.allTimeProjects.length &&
    !allSessions.length &&
    !sessionSummary.todayMinutes &&
    !sessionSummary.weekMinutes &&
    !todayActivityCount &&
    !config.sourceCompletions.length;
  const byDay = new Map<string, SessionEntryRow[]>();
  if (tab === "all") {
    for (const session of filteredSessions?.entries ?? []) {
      const day = byDay.get(session.date);
      if (day) day.push(session);
      else byDay.set(session.date, [session]);
    }
  }
  const addButton = (
    <button
      className="sectionLinkButton mainActionButton mainActionButton--gold"
      onClick={onAddSession}
      type="button"
    >
      <UiIcon name="add" size={16} />
      実行記録を追加
    </button>
  );

  const openKeyboardMenu = (event: KeyboardEvent<HTMLElement>, session: SessionEntryRow) => {
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    onOpenSessionMenu(session, rect.left, rect.bottom + 4, event.currentTarget);
  };

  return (
    <section className="recordsView" data-skip-target="records" tabIndex={-1}>
      <header className="recordsViewHeader">
        <h1 className="topTitle topTitle--records">
          <UiIcon name="records" size={20} />
          記録
        </h1>
        <nav aria-label="記録の表示" className="recordsTabs" role="tablist">
          {(
            [
              ["review", "ふりかえり"],
              ["planning", "今週を決める"],
              ["all", "すべての記録"],
            ] as const
          ).map(([key, label]) => (
            <button
              ref={key === "all" ? allTab : undefined}
              aria-selected={tab === key}
              className={tab === key ? "recordsTab recordsTab--active" : "recordsTab"}
              key={key}
              onClick={() => setTab(key)}
              role="tab"
              type="button"
            >
              {tab === key && (
                <motion.span
                  aria-hidden="true"
                  className="recordsTabFace"
                  layoutId={reducedMotion ? undefined : "records-tab-face"}
                  transition={springSnappy}
                />
              )}
              <span className="recordsTabLabel">{label}</span>
            </button>
          ))}
        </nav>
        {tab === "review" && addButton}
      </header>

      {tab === "review" && (
        <div className="recordsTabPanel" role="tabpanel">
          <div className="recordsPanorama">
            <RecordLandscape />
            <div className="reviewDate">
              <UiIcon name="clock" size={16} />
              {recordDate(date, true)}
            </div>
            <div className="recordsStats">
              <div>
                <span>今日</span>
                <strong>{formatDuration(sessionSummary?.todayMinutes ?? 0)}</strong>
              </div>
              <div>
                <span>今週</span>
                <strong>{formatDuration(sessionSummary?.weekMinutes ?? 0)}</strong>
              </div>
              <div>
                <span>活動日数</span>
                <strong>{sessionSummary?.activeDays ?? 0}日</strong>
              </div>
            </div>
            {empty && (
              <div className="recordsFirst">
                <span>一手を始めると、ここに記録が残ります。</span>
                <button className="primaryButton" type="button" onClick={onDone}>
                  今やる一手へ
                </button>
              </div>
            )}
          </div>
          <div className="reviewColumns">
            <div>
              <TodayActivitySection
                onCopy={onCopyActivity}
                copying={copyingActivity}
                count={todayActivityCount}
                entries={todayActivityEntries}
                onOpenSessionEdit={onOpenSessionEdit}
                onOpenSessionMenu={onOpenSessionMenu}
                projects={config.projects}
              />
              {config.sourceCompletions.length > 0 && (
                <section className="recordsSection sourceCompletionSection">
                  <div className="sectionHeading">
                    <div className="recordsInlineHeading">
                      <h2>完了した項目</h2>
                      <span>今後の候補から外した、完了済みの項目</span>
                    </div>
                    <span>{config.sourceCompletions.length}件</span>
                  </div>
                  <div className="sourceCompletionList">
                    {[...config.sourceCompletions].reverse().map((completion) => (
                      <div className="sourceCompletionRow" key={completion.id}>
                        <div className="sourceCompletionMeta">
                          <span>
                            {completionDay(completion.completedAt, config.settings.dayStartHour)}
                          </span>
                          <span>
                            {completion.sourceType === "nextStep" ? "次の一手" : "やりたいこと"}
                          </span>
                          {completion.projectNameSnapshot && (
                            <span>{completion.projectNameSnapshot}</span>
                          )}
                        </div>
                        <strong>
                          <UiIcon name="check" size={16} />
                          {completion.textSnapshot}
                        </strong>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
            <section className="recordsSection reviewProjects">
              <div className="sectionHeading">
                <h2 aria-label={cumulative ? "プロジェクト別累計" : "プロジェクト別（今週）"}>
                  プロジェクト別
                </h2>
                <div className="segmentRow" role="group" aria-label="集計期間">
                  {[false, true].map((all) => (
                    <button
                      key={String(all)}
                      type="button"
                      aria-pressed={cumulative === all}
                      className={
                        cumulative === all ? "segmentButton segmentButton--active" : "segmentButton"
                      }
                      onClick={() => setCumulative(all)}
                    >
                      {cumulative === all && (
                        <motion.span
                          aria-hidden="true"
                          className="segmentFace"
                          layoutId={reducedMotion ? undefined : "project-scope-face"}
                          transition={springSnappy}
                        />
                      )}
                      <span className="segmentLabel">{all ? "累計" : "今週"}</span>
                    </button>
                  ))}
                </div>
              </div>
              {projects?.length ? (
                <div className="recordsAccordionList" key={String(cumulative)}>
                  {projects.map((project) => {
                    const key = projectRowKey(project.projectId, project.label);
                    const expanded = expandedRows[key] === true;
                    const sessions = sessionsForProject(
                      cumulative ? allSessions : weekSessions,
                      project.projectId,
                      project.label,
                    );
                    const pageCount = Math.max(1, Math.ceil(sessions.length / HISTORY_PAGE_SIZE));
                    const page = Math.min(cumulativePages[key] ?? 1, pageCount);
                    const pageSessions = !cumulative
                      ? sessions
                      : sessions.slice((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE);
                    const source = project.projectId
                      ? config.projects.find((item) => item.id === project.projectId)
                      : undefined;
                    return (
                      <article className="recordsAccordion" key={key}>
                        <button
                          aria-expanded={expanded}
                          className="recordsAccordionSummary"
                          onClick={() =>
                            setExpandedRows((current) => ({ ...current, [key]: !expanded }))
                          }
                          type="button"
                        >
                          <UiIcon name={expanded ? "chevronDown" : "chevronRight"} size={16} />
                          {project.projectId ? (
                            <ProjectIdentity
                              colorId={source?.colorId}
                              iconId={source?.iconId}
                              name={project.label}
                              projectId={project.projectId}
                            />
                          ) : (
                            <span>{project.label}</span>
                          )}
                          <span>
                            {cumulative ? `${project.activeDays}日` : `${sessions.length}回`}
                          </span>
                          <strong>{project.totalMinutes}分</strong>
                        </button>
                        {expanded && (
                          <div className="recordsAccordionBody">
                            {pageSessions.length ? (
                              pageSessions.map((session) => (
                                <div className="recordsActionHistoryRow" key={session.rowKey}>
                                  <time>{session.date}</time>
                                  <span {...tip(actionSnapshot(session), { overflow: true })}>
                                    {actionSnapshot(session)}
                                  </span>
                                  <strong>{session.minutes}分</strong>
                                </div>
                              ))
                            ) : (
                              <p className="quietText quietText--small">
                                該当する実行記録はありません。
                              </p>
                            )}
                            {cumulative && sessions.length > HISTORY_PAGE_SIZE && (
                              <nav
                                aria-label={`${project.label}の履歴ページ`}
                                className="recordsPagination"
                              >
                                <button
                                  className="mainActionButton mainActionButton--neutral"
                                  disabled={page <= 1}
                                  onClick={() =>
                                    setCumulativePages((current) => ({
                                      ...current,
                                      [key]: page - 1,
                                    }))
                                  }
                                  type="button"
                                >
                                  ‹ 前へ
                                </button>
                                {Array.from({ length: Math.min(7, pageCount) }, (_, index) => Math.max(1, Math.min(page - 3, pageCount - 6)) + index).map(
                                  (number) => (
                                    <button
                                      aria-current={page === number ? "page" : undefined}
                                      className="mainActionButton mainActionButton--neutral"
                                      key={number}
                                      onClick={() =>
                                        setCumulativePages((current) => ({
                                          ...current,
                                          [key]: number,
                                        }))
                                      }
                                      type="button"
                                    >
                                      {number}
                                    </button>
                                  ),
                                )}
                                <button
                                  className="mainActionButton mainActionButton--neutral"
                                  disabled={page >= pageCount}
                                  onClick={() =>
                                    setCumulativePages((current) => ({
                                      ...current,
                                      [key]: page + 1,
                                    }))
                                  }
                                  type="button"
                                >
                                  次へ ›
                                </button>
                              </nav>
                            )}
                            {!cumulative ? (
                              <footer>
                                <span>{sessions.length}回</span>
                                <strong>合計 {project.totalMinutes}分</strong>
                              </footer>
                            ) : (
                              <footer>
                                <span>
                                  新しい順 /{" "}
                                  {sessions.length
                                    ? `${(page - 1) * HISTORY_PAGE_SIZE + 1}–${Math.min(page * HISTORY_PAGE_SIZE, sessions.length)}件を表示`
                                    : "0件"}
                                </span>
                                <strong>合計 {project.totalMinutes}分</strong>
                              </footer>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="quietText">
                  {cumulative ? "実行記録はまだありません。" : "今週の実行記録はありません。"}
                </p>
              )}
              <button
                className="recordLink"
                type="button"
                onClick={() => {
                  setTab("all");
                  allTab.current?.focus();
                }}
              >
                すべての記録を見る
              </button>
            </section>
          </div>
        </div>
      )}

      {tab === "planning" && (
        <div className="recordsTabPanel" role="tabpanel">
          <WeeklyPlanning
            config={config}
            onCopyError={onCopyError}
            onDone={onDone}
            onMarkReviewed={onMarkReviewed}
            onOpenImport={onOpenImport}
            onRewriteNextStep={onRewriteNextStep}
            onWeeklyFocusChange={onWeeklyFocusChange}
            reviewingProjectId={reviewingProjectId}
            staleNextStepDays={staleNextStepDays}
            staleNextStepProjects={staleNextStepProjects}
            reviewFailed={reviewFailed}
            weeklyReview={weeklyReview}
          />
        </div>
      )}

      {tab === "all" && (
        <div className="recordsTabPanel" role="tabpanel">
          <section className="recordsSection">
            <div className="sectionHeading recordsFilters">
              <div className="filterGroup" aria-label="期間">
                <div className="segmentRow">
                  {(
                    [
                      ["week", "今週"],
                      ["today", "今日"],
                      ["all", "すべて"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      aria-pressed={sessionDateScope === value}
                      className={
                        sessionDateScope === value
                          ? "segmentButton segmentButton--active"
                          : "segmentButton"
                      }
                      key={value}
                      onClick={() => onDateScopeChange(value)}
                      type="button"
                    >
                      {sessionDateScope === value && (
                        <motion.span
                          aria-hidden="true"
                          className="segmentFace"
                          layoutId={reducedMotion ? undefined : "records-scope-face"}
                          transition={springSnappy}
                        />
                      )}
                      <span className="segmentLabel">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <select
                aria-label="プロジェクト"
                className="textInput"
                value={sessionProjectFilter}
                onChange={(event) => onProjectFilterChange(event.target.value)}
              >
                <option value="">全プロジェクト</option>
                {config.projects.map((project) => (
                  <option value={project.id} key={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
              <input
                autoComplete="off"
                aria-label="実行記録を検索"
                className="textInput"
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="実行内容やプロジェクトを検索"
                value={sessionSearch}
              />
              {addButton}
            </div>
            {filteredSessions?.entries.length ? (
              <div className="recordDays">
                <span className="quietText">
                  {filteredSessions.entries.length}件 合計{" "}
                  {formatDuration(minutesOf(filteredSessions.entries))}
                </span>
                {Array.from(byDay, ([day, entries]) => (
                  <section key={day}>
                    <h3>
                      {day === date && "今日　"}
                      {recordDate(day, day.slice(0, 4) !== date.slice(0, 4))}
                      <span>{formatDuration(minutesOf(entries))}</span>
                    </h3>
                    <div className="recentSessionList recordsCompactList">
                      {entries.map((session) => (
                        <article
                          className="recentSessionRow recordsCompactRow"
                          key={session.rowKey}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            onOpenSessionMenu(
                              session,
                              event.clientX,
                              event.clientY,
                              event.currentTarget,
                            );
                          }}
                          onClick={() => onOpenSessionEdit(session)}
                          onKeyDown={(event) => {
                            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                              event.preventDefault();
                              onOpenSessionEdit(session);
                            } else openKeyboardMenu(event, session);
                          }}
                          tabIndex={0}
                        >
                          <time dateTime={session.date}>{session.startedAt}</time>
                          {session.projectId ? (
                            <ProjectIdentity
                              iconId={
                                config.projects.find((item) => item.id === session.projectId)
                                  ?.iconId
                              }
                              colorId={
                                config.projects.find((item) => item.id === session.projectId)
                                  ?.colorId
                              }
                              compact
                              name={session.label}
                              projectId={session.projectId}
                            />
                          ) : (
                            <strong>{session.label}</strong>
                          )}
                          <span
                            className="recordsCompactAction"
                            {...tip(actionSnapshot(session), { overflow: true })}
                          >
                            {actionSnapshot(session)}
                          </span>
                          <strong>{session.minutes}分</strong>
                          <button
                            aria-label={`${session.date} ${session.label}の操作`}
                            className="sourceRowMenu recordsSessionMenuButton"
                            onClick={(event) => {
                              event.stopPropagation();
                              const rect = event.currentTarget.getBoundingClientRect();
                              onOpenSessionMenu(
                                session,
                                rect.left,
                                rect.bottom,
                                event.currentTarget,
                              );
                            }}
                            onPointerDown={(event) => event.stopPropagation()}
                            type="button"
                          >
                            ⋯
                          </button>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <EmptyHint icon="search" heading="条件に一致する実行記録がありません"
                detail="検索語またはフィルターを変更してください。" />
            )}
          </section>

          <details
            className="recordsSection recordsOlderNotes"
            onToggle={(event) => setOlderNotesOpen(event.currentTarget.open)}
            open={olderNotesOpen}
          >
            <summary tabIndex={0}>
              <UiIcon name={olderNotesOpen ? "chevronDown" : "chevronRight"} size={16} />
              {notesHistory?.entries.length
                ? `以前のメモ（${notesHistory.entries.length}日）`
                : "以前のメモ"}
            </summary>
            {notesHistory?.entries.length ? (
              <div className="notesHistoryList">
                {notesHistory.entries.map((entry) => (
                  <div className="notesHistoryDay" key={entry.date}>
                    <strong>{entry.date}</strong>
                    <div className="notesList">
                      {threeNotes(entry.items).map((item, index) => (
                        <input
                          autoComplete="off"
                          aria-label={`${entry.date} できたこと ${index + 1}`}
                          className="textInput"
                          key={index}
                          maxLength={120}
                          onBlur={() => onHistoryNoteBlur(entry.date)}
                          onChange={(event) =>
                            onHistoryNoteChange(entry.date, index, event.target.value)
                          }
                          value={item}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="quietText">以前のメモはありません。</p>
            )}
          </details>
        </div>
      )}
    </section>
  );
}
