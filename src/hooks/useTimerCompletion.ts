import { setTodayRetryPending } from "../tauri";
import { useEffect, useRef, useState } from "react";
import type { TodayAdoptions } from "../todayAdoptions";
import type { useTodayRest } from "./useTodayRest";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { AppConfig, LauncherNextStep, LauncherProject } from "../types";
import type { ActiveTimer, CompletionFollowup } from "../app/dashboardTypes";
import type { ConfirmDialogRequest } from "../components/ConfirmDialog";
import type { SharedDeps } from "./sharedDeps";
import type { useTimerRuntime } from "./useTimerRuntime";
import { sessionMinutes } from "../timerRuntime";
import { sameSourceGeneration } from "../timerSource";
import {
  completeTodayItemAndPrepareSource,
  completeWishlistAfterToday,
} from "../completionFollowup";
import type { TodayCompletionSource } from "../app/dashboardTypes";
import { createStableId } from "../app/helpers";

export interface TimerCompletionDeps
  extends
    Pick<
      SharedDeps,
      | "activeTimer"
      | "activeTimerRef"
      | "completionPrompt"
      | "config"
      | "configRef"
      | "earlyStopRef"
      | "finishingTimerRef"
      | "persistConfig"
      | "plannedCommitRef"
      | "requestConfirmation"
      | "setActiveTimer"
      | "setCompletionPrompt"
      | "setDoNowCompletionHold"
      | "setDoNowExcludedProjectId"
      | "setDoNowPickedProjectId"
      | "setEarlyStop"
      | "setNow"
      | "showCompletionFeedback"
      | "showToast"
    >,
    Pick<ReturnType<typeof useTimerRuntime>, "finishTimer" | "recordTimerSession"> {
  refreshForRetry: () => Promise<boolean>;
  completionEpoch: number;
  adoptions: TodayAdoptions;
  markRest: ReturnType<typeof useTodayRest>["completed"];
  blocked: boolean;
  completionCanEditResume: boolean;
  completionExtendDraft: string;
  completionFollowupTimerRef: MutableRefObject<number | null>;
  completionProject: LauncherProject | undefined;
  completionResumeSavingRef: MutableRefObject<boolean>;
  confirmDialogRef: MutableRefObject<ConfirmDialogRequest | null>;
  nextStepReviewBusy: string | null;
  queuedCompletionFollowupsRef: MutableRefObject<Set<string>>;
  setCompletionFollowup: Dispatch<SetStateAction<CompletionFollowup | null>>;
  setCompletionResumeSaving: Dispatch<SetStateAction<boolean>>;
  setDoNowCompletionSaving: Dispatch<SetStateAction<boolean>>;
  setEarlyStopSaving: Dispatch<SetStateAction<boolean>>;
  setNextStepReviewBusy: Dispatch<SetStateAction<string | null>>;
  setStaleNextStepProjectIds: Dispatch<SetStateAction<string[]>>;
  timerResumeDraft: string;
}

type CompletionAttempt = {
  timer: ActiveTimer;
  stoppedAt: number;
  sourceKey: string;
  adoptionId: number;
  text: string;
};

export function useTimerCompletion(deps: TimerCompletionDeps) {
  const {
    activeTimer,
    activeTimerRef,
    config,
    configRef,
    earlyStopRef,
    finishingTimerRef,
    plannedCommitRef,
    setActiveTimer,
    setCompletionPrompt,
    setCompletionFollowup,
    setCompletionResumeSaving,
    setEarlyStop,
    setDoNowCompletionHold,
    showToast,
    persistConfig,
    requestConfirmation,
    finishTimer,
    recordTimerSession,
    setNow,
    showCompletionFeedback,
    setDoNowExcludedProjectId,
    setDoNowPickedProjectId,
    setDoNowCompletionSaving,
    setEarlyStopSaving,
    queuedCompletionFollowupsRef,
    completionFollowupTimerRef,
    confirmDialogRef,
    completionExtendDraft,
    completionPrompt,
    completionResumeSavingRef,
    completionCanEditResume,
    completionProject,
    timerResumeDraft,
    nextStepReviewBusy,
    setNextStepReviewBusy,
    setStaleNextStepProjectIds,
  } = deps;

  const { adoptions, markRest } = deps;
  const [retries, setRetries] = useState<CompletionAttempt[]>([]);
  const [retrying, setRetrying] = useState<number | null>(null);
  const retryLock = useRef(false);
  const wasPending = useRef(false);
  const pending = retries.length > 0;
  useEffect(() => {
    if (pending === wasPending.current) return;
    wasPending.current = pending;
    void setTodayRetryPending(pending).catch(() => {
      if (pending) showToast("warn", "終了すると今日の完了の再試行はできなくなります");
    });
  }, [pending, showToast]);
  const blocked = useRef(deps.blocked);
  blocked.current = deps.blocked;
  const [waiting, setWaiting] = useState(false);
  const followups = useRef<Array<() => void>>([]);

  const epoch = useRef(deps.completionEpoch);
  useEffect(() => {
    if (epoch.current === deps.completionEpoch) return;
    epoch.current = deps.completionEpoch;
    setRetries([]);
    setWaiting(false);
    followups.current.length = 0;
    if (completionFollowupTimerRef.current !== null) {
      window.clearTimeout(completionFollowupTimerRef.current);
      completionFollowupTimerRef.current = null;
    }
  }, [deps.completionEpoch, completionFollowupTimerRef]);

  const queueCompletionFollowup = (
    key: string,
    source: TodayCompletionSource | null,
    text: string,
    previousNextStep?: LauncherNextStep,
    minutes?: number,
    startedAt?: string,
    endedAt?: string,
  ) => {
    if (!source || queuedCompletionFollowupsRef.current.has(key)) return;
    // P10-09 (§8.1): a Next Step completion always asks where to start next, even when the
    // Project has no wishlist items yet.
    if (source.kind === "nextStep" && !source.isCurrentSnapshot) return;
    queuedCompletionFollowupsRef.current.add(key);
    const date = configRef.current?.today.date;
    followups.current.push(() => {
      if (configRef.current?.today.date !== date) return;
      if (source.kind === "nextStep") {
        // The Project must still be there and its Next Step must still be empty.
        const current = configRef.current;
        const project = current?.projects.find((item) => item.id === source.projectId);
        if (project && !project.nextStep?.text.trim()) {
          setCompletionFollowup({
            key,
            source,
            text,
            minutes,
            previousNextStep,
            startedAt,
            endedAt,
          });
        }
        return;
      }
      requestConfirmation({
        title: "この「やりたいこと」はどうしますか？",
        subject: `「${text}」`,
        message: "完了にすると、やりたいことから外します。今日の3件と実行記録は残ります。",
        confirmLabel: "完了にする",
        cancelLabel: "まだやりたい",
        onConfirm: async () => {
          const current = configRef.current;
          if (!current) return false;
          const next = completeWishlistAfterToday(
            current,
            source,
            text,
            new Date().toISOString(),
            createStableId(),
          );
          if (!next) {
            showToast("warn", "元のやりたいことが見つかりません");
            return false;
          }
          return (await persistConfig(next)) === "ok";
        },
      });
    });
    if (completionFollowupTimerRef.current !== null) return;
    setWaiting(true);
    const showFollowup = () => {
      if (!blocked.current && !confirmDialogRef.current) followups.current.shift()?.();
      if (followups.current.length) {
        completionFollowupTimerRef.current = window.setTimeout(showFollowup, 250);
      } else {
        completionFollowupTimerRef.current = null;
        setWaiting(false);
      }
    };
    completionFollowupTimerRef.current = window.setTimeout(showFollowup, 1100);
  };

  const showTimerCompletionFeedback = (
    timer: ActiveTimer,
    current: AppConfig,
    nextItems: AppConfig["today"]["items"],
    completedSourceKey: string | null,
    stoppedAt: number,
  ) => {
    const key = `timer:${current.today.date}:${timer.instanceId}`;
    const all =
      completedSourceKey && nextItems.length === 3 && nextItems.every((item) => item.done);
    const newer = activeTimerRef.current && activeTimerRef.current.instanceId !== timer.instanceId;
    if (
      !newer &&
      !all &&
      timer.doNowSnapshot &&
      (timer.continuedAfterCompletion || !completedSourceKey)
    ) {
      setDoNowCompletionHold({
        ...timer.doNowSnapshot,
        date: current.today.date,
        minutes: sessionMinutes(timer, stoppedAt),
      });
    }
    if (!newer && completedSourceKey && timer.doNowSnapshot) {
      setDoNowExcludedProjectId(timer.doNowSnapshot.projectId);
      setDoNowPickedProjectId(null);
    }
    if (all) {
      if (!newer) setDoNowCompletionHold(null);
      markRest(current.today.date, { key, kind: "todayAll", label: timer.note || timer.label });
      return;
    }
    if (completedSourceKey) {
      showCompletionFeedback({
        key,
        kind: "today",
        label: timer.note || timer.label,
        sourceKey: completedSourceKey,
      });
      return;
    }
  };

  // Capture identity BEFORE appending the session. Never reconstruct a timer
  // or copy a newer adoption's generation when retrying the second write.
  const capture = (timer: ActiveTimer, stoppedAt: number): CompletionAttempt | null => {
    const current = configRef.current;
    const entry = current && adoptions.match(current, timer);
    const adoptionId = adoptions.identity(timer);
    return entry && adoptionId !== undefined
      ? { timer, stoppedAt, sourceKey: entry.sourceKey, adoptionId, text: entry.item.text }
      : null;
  };

  const commitToday = async (attempt: CompletionAttempt) => {
    const { timer, stoppedAt, sourceKey, adoptionId } = attempt;
    const current = configRef.current;
    const entry = current && adoptions.match(current, timer);
    const stale = () => {
      showToast("warn", "今日の項目が変更されたか、すでに完了しています。記録はそのままです");
      return "stale";
    };
    if (
      !current ||
      !entry ||
      entry.sourceKey !== sourceKey ||
      adoptions.identity(timer) !== adoptionId
    )
      return stale();
    const prepared = completeTodayItemAndPrepareSource(
      current,
      sourceKey,
      new Date(stoppedAt).toISOString(),
      createStableId(),
      { sourceGenerationId: timer.sourceGenerationId },
    );
    if (prepared.config === current) return stale();
    const result = await persistConfig(prepared.config, false, {
      errorToastMessage: "今日の完了を保存できませんでした",
    });
    if (result === "save_failed") {
      setRetries((list) =>
        list.some((item) => item.timer.instanceId === timer.instanceId) ? list : [...list, attempt],
      );
      return "failed";
    }
    if (result !== "ok" || configRef.current?.today.date !== timer.todayDate) return stale();
    showTimerCompletionFeedback(timer, current, prepared.config.today.items, sourceKey, stoppedAt);
    queueCompletionFollowup(
      `timer:${current.today.date}:${timer.instanceId}:${sourceKey}`,
      prepared.source,
      entry.item.text,
      current.projects.find((project) => project.id === prepared.source?.projectId)?.nextStep,
      sessionMinutes(timer, stoppedAt),
      new Date(timer.startedAtMs).toISOString(),
      new Date(stoppedAt).toISOString(),
    );
    return "saved";
  };

  const retry = async (attempt: CompletionAttempt) => {
    if (retryLock.current || plannedCommitRef.current || finishingTimerRef.current !== null) return;
    retryLock.current = true;
    setRetrying(attempt.timer.instanceId);
    try {
      if (!(await deps.refreshForRetry())) {
        showToast("warn", "最新の設定を確認できませんでした。少し待ってからもう一度お試しください");
        return;
      }
      if ((await commitToday(attempt)) !== "failed") {
        setRetries((list) => list.filter((item) => item !== attempt));
      }
    } finally {
      retryLock.current = false;
      setRetrying(null);
    }
  };

  const resolveEarlyStop = async (complete: boolean) => {
    const pending = earlyStopRef.current;
    if (
      !pending ||
      finishingTimerRef.current !== null ||
      activeTimerRef.current?.instanceId !== pending.timer.instanceId
    )
      return false;
    finishingTimerRef.current = pending.timer.instanceId;
    const attempt = complete && capture(pending.timer, pending.stoppedAt);
    setEarlyStopSaving(true);
    try {
      if (!pending.recorded) {
        if (!(await recordTimerSession(pending.timer, pending.stoppedAt, "manual"))) return false;
        pending.recorded = true;
      }
      if (attempt && attempt.sourceKey === pending.sourceKey) await commitToday(attempt);
      else if (complete) showToast("warn", "今日の対象が変わったため、記録だけを保存しました");
      earlyStopRef.current = null;
      setEarlyStop(null);
      activeTimerRef.current = null;
      setActiveTimer(null);
      return true;
    } finally {
      finishingTimerRef.current = null;
      setEarlyStopSaving(false);
    }
  };

  const parsed = Number(completionExtendDraft);
  const completionExtendMinutes =
    /^\d+$/.test(completionExtendDraft) && parsed >= 1 && parsed <= 240 ? parsed : 0;

  const continueCompletedTimer = () => {
    if (
      !completionExtendMinutes ||
      !completionPrompt ||
      completionResumeSavingRef.current ||
      plannedCommitRef.current ||
      finishingTimerRef.current !== null
    )
      return;
    const timer = activeTimerRef.current;
    if (
      !activeTimer || !timer || timer.instanceId !== activeTimer.instanceId ||
      timer.sourceId !== completionPrompt.sourceId ||
      timer.targetMinutes !== completionPrompt.targetMinutes
    ) return;
    setCompletionPrompt(null);
    const continuedAt = Date.now();
    setNow(continuedAt);

    // V151-S7: the time spent on the prompt is not counted; the extension starts from the press.
    // Count a forward gap as waiting. A backward jump must not subtract
    // work already completed or make the new countdown longer.
    const gapMs = continuedAt - (timer.expiredAtMs ?? continuedAt);
    const extended = {
      ...timer,
      continuedAfterCompletion: true,
      targetMinutes:
        (timer.targetMinutes ?? completionPrompt.targetMinutes) + completionExtendMinutes,
      pausedTotalMs: timer.pausedTotalMs + Math.max(0, gapMs),
      clockRollbackMs: (timer.clockRollbackMs ?? 0) + Math.max(0, -gapMs),
      expiredAtMs: null,
    };
    activeTimerRef.current = extended;
    setActiveTimer(extended);
  };

  const finishCompletedTimer = () => {
    if (plannedCommitRef.current || finishingTimerRef.current !== null || earlyStopRef.current)
      return;
    const completedTimer = activeTimerRef.current;
    if (!completedTimer || activeTimer?.instanceId !== completedTimer.instanceId) return;
    if (
      !completedTimer.continuedAfterCompletion &&
      (!completionPrompt || completedTimer.sourceId !== completionPrompt.sourceId)
    ) {
      setCompletionPrompt(null);
      return;
    }

    plannedCommitRef.current = true;
    const stoppedAt = completedTimer.expiredAtMs ?? Date.now();
    const attempt = capture(completedTimer, stoppedAt);
    setCompletionResumeSaving(true);
    if (
      completedTimer.doNowSnapshot &&
      completedTimer.continuedAfterCompletion &&
      configRef.current
    ) {
      setDoNowCompletionHold({
        ...completedTimer.doNowSnapshot,
        date: configRef.current.today.date,
        minutes: sessionMinutes(completedTimer, stoppedAt),
      });
      setDoNowCompletionSaving(true);
    }
    let completed = false;
    void finishTimer(completedTimer, "complete")
      .then(async (finished) => {
        if (!finished) return false;
        const current = configRef.current;
        if (!current) return true;
        if (attempt) {
          if ((await commitToday(attempt)) !== "saved") return false;
        } else {
          showTimerCompletionFeedback(
            completedTimer,
            current,
            current.today.items,
            null,
            stoppedAt,
          );
        }
        completed = true;
        return true;
      })
      .finally(() => {
        if (completedTimer.doNowSnapshot && completedTimer.continuedAfterCompletion) {
          setDoNowCompletionSaving(false);
          if (!completed) setDoNowCompletionHold(null);
        }
        setCompletionResumeSaving(false);
        plannedCommitRef.current = false;
      });
  };

  const submitCompletedTimer = async () => {
    if (
      completionResumeSavingRef.current ||
      plannedCommitRef.current ||
      finishingTimerRef.current !== null ||
      earlyStopRef.current
    ) {
      return;
    }
    if (completionCanEditResume && completionProject?.nextStep) {
      const trimmed = timerResumeDraft.trim();
      const currentResume = completionProject.nextStep.resumeNote?.trim() ?? "";
      if (trimmed !== currentResume) {
        const currentConfig = configRef.current;
        const liveProject = currentConfig?.projects.find(
          (project) => project.id === completionProject.id,
        );
        if (
          currentConfig &&
          liveProject?.nextStep &&
          sameSourceGeneration(
            liveProject.nextStep.generationId,
            completionProject.nextStep.generationId,
          )
        ) {
          completionResumeSavingRef.current = true;
          setCompletionResumeSaving(true);
          try {
            const nextStep: LauncherNextStep = { ...liveProject.nextStep };
            if (trimmed) {
              nextStep.resumeNote = trimmed;
            } else {
              delete nextStep.resumeNote;
            }
            const nextConfig: AppConfig = {
              ...currentConfig,
              projects: currentConfig.projects.map((project) =>
                project.id === liveProject.id ? { ...project, nextStep } : project,
              ),
            };
            await persistConfig(nextConfig, false, {
              errorToastMessage: "次はここからを保存できませんでした",
            });
          } finally {
            completionResumeSavingRef.current = false;
            setCompletionResumeSaving(false);
          }
        }
      }
    }
    finishCompletedTimer();
  };

  const pendingReviews = useRef(new Set<string>());
  const markNextStepReviewed = async (projectId: string) => {
    if (!config) return false;
    // P10-05: one press at a time — the button is disabled while the save runs.
    if (nextStepReviewBusy === projectId || pendingReviews.current.has(projectId)) return false;
    pendingReviews.current.add(projectId);
    setNextStepReviewBusy(projectId);
    try {
      const reviewedAt = new Date().toISOString();
      const saved = await persistConfig({
        ...config,
        projects: config.projects.map((project) =>
          project.id === projectId && project.nextStep
            ? { ...project, nextStep: { ...project.nextStep, reviewedAt } }
            : project,
        ),
      });
      if (saved === "ok") {
        setStaleNextStepProjectIds((ids) => ids.filter((id) => id !== projectId));
      }
      return saved === "ok";
    } finally {
      pendingReviews.current.delete(projectId);
      setNextStepReviewBusy((id) => id === projectId ? null : id);
    }
  };

  return {
    retries,
    retry,
    retrying,
    waiting,
    resolveEarlyStop,
    completionExtendMinutes,
    continueCompletedTimer,
    finishCompletedTimer,
    submitCompletedTimer,
    markNextStepReviewed,
  };
}
