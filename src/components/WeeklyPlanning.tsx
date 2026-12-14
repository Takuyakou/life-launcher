import { RecordLandscape } from "./Scenery";
import { ProjectIcon } from "./ProjectIcon";
import { useEffect, useState } from "react";
import { animate, useReducedMotion } from "motion/react";
import type { LauncherProject, AppConfig, WeeklyReviewResponse } from "../types";
import { buildWeeklyPrompt } from "../content/weeklyPrompt";
import {
  formatDuration,
  formatWeekRange,
  weeklyCompletedItems,
  weeklyProjectFacts,
} from "../weeklyPlanning";
import { resolveProjectColorId } from "../projectIdentity";
import { CopyButton } from "./CopyButton";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";

type WeeklyPlanningProps = {
  config: AppConfig;
  reviewFailed: boolean;
  weeklyReview: WeeklyReviewResponse | null;
  staleNextStepProjects: LauncherProject[];
  staleNextStepDays: Map<string, number>;
  reviewingProjectId?: string | null;
  onWeeklyFocusChange: (projectId: string, checked: boolean) => void;
  onRewriteNextStep: (project: LauncherProject) => void;
  onMarkReviewed: (projectId: string) => void;
  onOpenImport: () => void;
  onDone: () => void;
  onCopyError: () => void;
};

const COMPLETED_LIMIT = 8;

export function WeeklyPlanning({
  config,
  weeklyReview,
  reviewFailed,
  staleNextStepProjects,
  staleNextStepDays,
  reviewingProjectId = null,
  onWeeklyFocusChange,
  onRewriteNextStep,
  onMarkReviewed,
  onOpenImport,
  onDone,
  onCopyError,
}: WeeklyPlanningProps) {
  const projects = weeklyProjectFacts(config, weeklyReview);
  const completed = weeklyCompletedItems(config, weeklyReview);
  const visibleCompleted = completed.slice(0, COMPLETED_LIMIT);
  const focusProjects = config.projects.filter((project) => project.weeklyFocus === true);
  const stale = staleNextStepProjects.map((project) => ({
    project,
    days: staleNextStepDays.get(project.id) ?? 0,
  }));
  const weekRange = weeklyReview
    ? formatWeekRange(weeklyReview.previousWeekStart, weeklyReview.previousWeekEnd)
    : null;
  const totalMinutes = weeklyReview?.totalMinutes ?? 0;
  const activeDays = weeklyReview?.activeDays ?? 0;
  const sessionCount =
    weeklyReview?.projects.reduce((sum, project) => sum + project.sessionCount, 0) ?? 0;
  const reducedMotion = useReducedMotion();
  const [counted, setCounted] = useState(() =>
    reducedMotion
      ? { minutes: totalMinutes, days: activeDays, count: sessionCount }
      : { minutes: 0, days: 0, count: 0 },
  );

  useEffect(() => {
    if (reducedMotion || (totalMinutes === 0 && activeDays === 0 && sessionCount === 0)) {
      setCounted({ minutes: totalMinutes, days: activeDays, count: sessionCount });
      return;
    }
    setCounted({ minutes: 0, days: 0, count: 0 });
    const control = animate(0, 1, {
      duration: 0.6,
      ease: [0.23, 1, 0.32, 1],
      onUpdate: (progress) => {
        setCounted({
          minutes: Math.round(totalMinutes * progress),
          days: Math.round(activeDays * progress),
          count: Math.round(sessionCount * progress),
        });
      },
    });
    return () => control.stop();
  }, [activeDays, reducedMotion, sessionCount, totalMinutes]);

  const copyPrompt = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard API is not available");
      await navigator.clipboard.writeText(buildWeeklyPrompt(config, weeklyReview, stale));
    } catch (error) {
      onCopyError();
      throw error;
    }
  };

  return (
    <div className="weeklyPlanning">
      <div className="weeklyPlanningColumns">
        <div className="weeklyPlanningColumn weeklyPlanningPlan">
          <section className="weeklyPlanningFocus" aria-labelledby="weekly-focus-title">
            <div className="weeklyPlanningFocusHead">
              <h3 id="weekly-focus-title">今週の重点</h3>
              <span>{focusProjects.length} / 3</span>
              <small>選ぶと自動保存</small>
            </div>
            <p>今週、先に取り組みたいものを3つまで選べます。</p>
            {config.projects.length === 0 ? (
              <p className="weeklyPlanningEmpty">プロジェクトがありません。</p>
            ) : (
              <div className="weeklyPlanningFocusButtons">
                {config.projects.map((project) => (
                  <button
                    aria-label={project.name}
                    aria-description={
                      focusProjects.length >= 3 && !project.weeklyFocus
                        ? "重点は3件までです。選択中の重点を外すと選べます。"
                        : project.nextStep?.text
                    }
                    aria-pressed={project.weeklyFocus === true}
                    className="weeklyPlanningFocusButton"
                    data-project-color={resolveProjectColorId(project.id, project.colorId)}
                    key={project.id}
                    onClick={() => onWeeklyFocusChange(project.id, project.weeklyFocus !== true)}
                    type="button"
                  >
                    {project?.iconId ? (
                      <ProjectIcon iconId={project.iconId} />
                    ) : (
                      <span aria-hidden="true" className="weeklyPlanningDot" />
                    )}
                    <span className="weeklyChoiceCopy">
                      <strong>{project.name}</strong>
                      <span>{project.nextStep?.text || "次の一手は未設定"}</span>
                    </span>
                    <span className="weeklyChoiceCheck" aria-hidden="true">
                      {project.weeklyFocus && <UiIcon name="check" size={16} />}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <div className="weeklyPlanningDone">
            <button className="primaryButton" onClick={onDone} type="button">
              今やる一手へ
            </button>
            <span>重点のプロジェクトは「今やる一手」で先に出ます</span>
          </div>
          <details className="weeklyAssistant">
            <summary tabIndex={0}>
              <UiIcon name="bolt" size={16} />
              AIと相談して一手を足す
              <UiIcon name="chevronRight" size={16} />
            </summary>
            <section aria-label="AIと相談する" className="weeklyPlanningAi">
              <div className="weeklyPlanningAiIntro">
                <h3>AIと相談して、今週の一手を足す</h3>
                <p>
                  コピーされるのは、プロジェクト(名前・色・アイコン・目標)・次の一手・やりたいこと・今週の重点・先週の時間と完了した項目だけです。アプリから外へは何も送りません。
                </p>
              </div>
              <div className="weeklyPlanningAiStep">
                <span aria-hidden="true" className="weeklyPlanningStepNumber">
                  1
                </span>
                <CopyButton label="先週の事実を付けてコピー" onCopy={copyPrompt} />
              </div>
              <div className="weeklyPlanningAiStep">
                <span aria-hidden="true" className="weeklyPlanningStepNumber">
                  2
                </span>
                <p>ChatGPT か Claude に貼って、返事の JSON をコピーする</p>
              </div>
              <div className="weeklyPlanningAiStep">
                <span aria-hidden="true" className="weeklyPlanningStepNumber">
                  3
                </span>
                <button className="weeklyPlanningImportButton" onClick={onOpenImport} type="button">
                  貼り付けて、足す内容を確かめる
                </button>
              </div>
            </section>
          </details>
        </div>
        <div className="weeklyPlanningColumn weeklyPlanningFacts">
          {!weeklyReview ? (
            <p className="weeklyPlanningEmpty" role={reviewFailed ? "alert" : "status"}>
              {reviewFailed
                ? "先週の記録を読み込めませんでした。"
                : "先週の記録を読み込んでいます…"}
            </p>
          ) : (
            <>
              <div className="weeklyPlanningSection">
                <RecordLandscape weekly />
                <h3 className="weeklyPlanningKicker">
                  先週の事実{weekRange ? ` ― ${weekRange}` : ""}
                </h3>
                <div className="weeklyPlanningStats">
                  <div>
                    <span>合計</span>
                    <strong aria-label={formatDuration(totalMinutes)}>
                      <span aria-hidden="true">{formatDuration(counted.minutes)}</span>
                    </strong>
                  </div>
                  <div>
                    <span>動いた日</span>
                    <strong aria-label={`${activeDays}日`}>
                      <span aria-hidden="true">{counted.days}日</span>
                    </strong>
                  </div>
                  <div>
                    <span>始めた回数</span>
                    <strong aria-label={`${sessionCount}回`}>
                      <span aria-hidden="true">{counted.count}回</span>
                    </strong>
                  </div>
                </div>
              </div>

              {projects.length === 0 ? (
                <p className="weeklyPlanningEmpty">先週の実行記録はありません。</p>
              ) : (
                <div className="weeklyPlanningProjectList">
                  {projects.map((project) => (
                    <div
                      className="weeklyPlanningProjectRow"
                      data-project-color={
                        project.project
                          ? resolveProjectColorId(project.project.id, project.project.colorId)
                          : undefined
                      }
                      key={project.key}
                    >
                      {project.project?.iconId ? (
                        <ProjectIcon iconId={project.project.iconId} />
                      ) : (
                        <span
                          aria-hidden="true"
                          className={
                            project.project
                              ? "weeklyPlanningDot"
                              : "weeklyPlanningDot weeklyPlanningDot--missing"
                          }
                        />
                      )}
                      <span
                        className="weeklyPlanningProjectName"
                        {...tip(project.label, { overflow: true })}
                      >
                        {project.label}
                      </span>
                      <span className="weeklyPlanningProjectCount">{project.sessionCount}回</span>
                      <span className="weeklyPlanningProjectMinutes">
                        {formatDuration(project.totalMinutes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="weeklyPlanningCompleted">
                <h3 className="weeklyPlanningKicker">完了にした項目 {completed.length}件</h3>
                {completed.length === 0 ? (
                  <p className="weeklyPlanningEmpty">先週、完了にした項目はありません。</p>
                ) : (
                  <ul>
                    {visibleCompleted.map((item) => (
                      <li key={item.id}>
                        <UiIcon name="check" size={16} />
                        <span {...tip(item.textSnapshot, { overflow: true })}>
                          {item.textSnapshot}
                        </span>
                      </li>
                    ))}
                    {completed.length > COMPLETED_LIMIT && (
                      <li className="weeklyPlanningMore">
                        ほか {completed.length - COMPLETED_LIMIT}件
                      </li>
                    )}
                  </ul>
                )}
              </div>
            </>
          )}
          {stale.length > 0 && (
            <section className="weeklyPlanningStale" aria-labelledby="weekly-stale-title">
              <h3 id="weekly-stale-title">しばらく動いていないもの</h3>
              <div className="weeklyPlanningStaleList">
                {stale.map(({ project, days }) => (
                  <div
                    className="weeklyPlanningStaleRow"
                    data-project-color={resolveProjectColorId(project.id, project.colorId)}
                    key={project.id}
                  >
                    {project?.iconId ? (
                      <ProjectIcon iconId={project.iconId} />
                    ) : (
                      <span aria-hidden="true" className="weeklyPlanningDot" />
                    )}
                    <div className="weeklyPlanningStaleCopy">
                      <strong>{project.name}</strong>
                      <span>
                        「{project.nextStep?.text ?? ""}」のまま{days}日
                      </span>
                    </div>
                    <div className="weeklyPlanningStaleActions">
                      <button
                        className="uiSmallButton nextStepFreshnessButton"
                        onClick={() => onRewriteNextStep(project)}
                        type="button"
                      >
                        小さくする
                      </button>
                      <button
                        className="uiSmallButton nextStepFreshnessButton"
                        disabled={reviewingProjectId === project.id}
                        onClick={() => onMarkReviewed(project.id)}
                        type="button"
                      >
                        このまま
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
