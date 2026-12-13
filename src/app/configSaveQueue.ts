import type { SwapRequest } from "../todaySwap";
// V165 PR 2.7: the orchestration around a config write, kept out of the component so the order and
// the restore rules can be tested without React.
//
//  - Writes are queued: a slow save can never land after a newer one.
//  - The optimistic value is shown at once; the queue only orders the writes.
//  - A failure falls back to the last config the server accepted (S), never to an optimistic value
//    that was itself never saved. If a newer optimistic write is already on screen it keeps its
//    place, and that write's own result decides the final state.
//  - A generation bump (software reset) makes every in-flight task stale: it must not write state,
//    and a task that is still waiting in the queue must not even reach the disk.

import type { AppConfig } from "../types";
import { SaveQueue, type PersistResult } from "./saveQueue";

export type ConfigSaveQueueDeps = {
  /** The real write (saveConfig). */
  save: (config: AppConfig, swap?: SwapRequest) => Promise<{ config: AppConfig }>;
  /** Re-applies the dashboard settings after a save when the caller asked for it. */
  applySettings: () => Promise<void>;
  readCurrent: () => AppConfig | null;
  /** Writes the config into the ref and the React state. */
  commit: (config: AppConfig) => void;
  /** The current write generation (a reset bumps it). */
  generation: () => number;
  resetInProgress: () => boolean;
  onSaveFailed: (message: string, overrideMessage?: string) => void;
  onApplyFailed: (message: string) => void;
  /** Runs when the settings were applied without an error. */
  onApplied?: () => void;
  /** Runs after every successful server write (dictionary notify, freshness reload, banner clear). */
  onCommitted: (config: AppConfig) => void;
  /** Runs after the apply attempt, whether it worked or not. */
  afterApply: () => void;
};

export class ConfigSaveQueue {
  private readonly queue = new SaveQueue();
  private committed: AppConfig | null = null;
  /** How many `persist()` calls have been made, so a rollback can prove nothing newer was queued. */
  private enqueued = 0;
  /** The sequence of the settings save whose apply failed, waiting for its rollback. */
  private failedApplySequence: number | null = null;

  constructor(private readonly deps: ConfigSaveQueueDeps) {}

  /** The last config the server accepted, i.e. S. */
  get committedConfig(): AppConfig | null {
    return this.committed;
  }

  /** The first load (and any reload from disk) is a committed config too. */
  noteCommitted(config: AppConfig): void {
    this.committed = config;
  }

  /**
   * V165 PR 2.7: puts the previous settings back after a failed apply, but only while the failed
   * settings save is still the newest thing that was queued. As soon as another save is queued
   * (even one that has not run yet), that save owns the state and this returns "stale".
   */
  rollbackAfterApplyFailure(nextConfig: AppConfig): Promise<PersistResult> {
    const sequence = this.failedApplySequence;
    this.failedApplySequence = null;
    if (sequence === null || this.enqueued !== sequence) return Promise.resolve("stale");
    return this.persist(nextConfig);
  }

  /**
   * v1.8.0 E3 (敵対的レビュー H-17): reading the config again from the disk waits behind the
   * writes queued before it, so a reload never puts an older file over a newer change that is
   * still being saved (and a write queued after it starts from what was read).
   */
  reload<T>(task: () => Promise<T>): Promise<T> {
    return this.queue.enqueue(task);
  }

  persist(
    nextConfig: AppConfig,
    applySettingsAfterSave = false,
    options?: { errorToastMessage?: string; swap?: SwapRequest },
  ): Promise<PersistResult> {
    const { commit, generation, resetInProgress } = this.deps;
    if (resetInProgress()) return Promise.resolve("stale");
    const writeGeneration = generation();
    const sequence = ++this.enqueued;
    commit(nextConfig);
    return this.queue.enqueue(async (): Promise<PersistResult> => {
      const { applySettings, onApplyFailed, onCommitted, onSaveFailed, readCurrent } = this.deps;
      // V165 PR 2.7: the task can wait behind another save. If a reset (or a newer generation)
      // happened while it waited, it must not write the old optimistic value to disk at all.
      if (resetInProgress() || writeGeneration !== generation()) return "stale";
      let response: { config: AppConfig };
      try {
        response = await this.deps.save(nextConfig, options?.swap);
      } catch (error) {
        if (resetInProgress() || writeGeneration !== generation()) return "stale";
        // Only the newest optimistic write may fall back, so a newer pending write is not lost.
        if (readCurrent() === nextConfig) {
          const fallback = this.committed;
          if (fallback) this.deps.commit(fallback);
        }
        const message = error instanceof Error ? error.message : String(error);
        onSaveFailed(message, options?.errorToastMessage);
        return "save_failed";
      }
      if (resetInProgress() || writeGeneration !== generation()) return "stale";

      this.committed = response.config;
      // Reconcile the screen with the server only when nothing newer is waiting on top of it.
      if (readCurrent() === nextConfig) this.deps.commit(response.config);
      onCommitted(response.config);

      if (!applySettingsAfterSave) return "ok";

      try {
        await applySettings();
        this.deps.onApplied?.();
        return "ok";
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Remember which save this was, so the rollback can refuse to run once a newer save is
        // queued behind it.
        this.failedApplySequence = sequence;
        onApplyFailed(message);
        return "apply_failed";
      } finally {
        this.deps.afterApply();
      }
    });
  }
}
