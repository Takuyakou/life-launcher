import type { AppConfig } from "./types";
import type { ActiveTimer } from "./app/dashboardTypes";
import { todayEntries } from "./app/helpers";
import { findTodayEntryForTimer, timerTodaySourceKey } from "./timerSource";

// Source generation is stable across removing and re-adopting a step. This
// in-memory identity lasts only for one uninterrupted adoption on one day.
export class TodayAdoptions {
  private ids = new Map<string, number>();
  private serial = 0;
  private date = "";

  observe(config: AppConfig) {
    const next = new Map<string, number>();
    for (const { item, sourceKey } of todayEntries(config.today.items)) {
      if (item.done) continue;
      const key = JSON.stringify([sourceKey, item.sourceGenerationId]);
      const existing = this.date === config.today.date ? this.ids.get(key) : undefined;
      next.set(key, existing ?? ++this.serial);
    }
    this.date = config.today.date;
    this.ids = next;
  }

  identity(timer: Pick<ActiveTimer, "sourceId" | "projectId" | "sourceGenerationId">) {
    return this.ids.get(JSON.stringify([timerTodaySourceKey(timer), timer.sourceGenerationId]));
  }

  match(config: AppConfig, timer: ActiveTimer) {
    if (config.today.date !== timer.todayDate || this.date !== timer.todayDate) return;
    if (timer.adoptionId !== undefined && this.identity(timer) !== timer.adoptionId) return;
    return findTodayEntryForTimer(todayEntries(config.today.items), timer);
  }

  reset() {
    this.ids.clear();
  }
}
