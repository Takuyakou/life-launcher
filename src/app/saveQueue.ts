// V165 PR 2.7: config saves go through one queue so two quick writes can never finish out of
// order. Without it, a slow first save could resolve after a fast second one and put its older
// server response back over the newer config.

export type PersistResult =
  /** The server accepted the write (and, if asked, the settings were applied). */
  | "ok"
  /** The write itself failed; the last committed config is the truth again. */
  | "save_failed"
  /** The write succeeded but applying the new settings failed; the caller decides to compensate. */
  | "apply_failed"
  /** A reset or a newer generation invalidated this task; it must not touch the state. */
  | "stale";

export class SaveQueue {
  private tail: Promise<unknown> = Promise.resolve();

  /**
   * Run `task` after every task queued before it, whether those succeeded or failed.
   * The returned promise resolves with this task's own result.
   */
  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    // Keep the chain alive even when a task rejects, so one failure cannot stall the queue.
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
