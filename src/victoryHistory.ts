import type { AppConfig, VictoryHistoryEntry } from "./types";

// V170 X2: the victory suggestions are the victory conditions achieved in the last few days
// (the owner's choice: "達成した三日以内のもの"), not the Next Steps or the first wish.

/** Days back from today that an achieved victory condition stays a suggestion (3 = from Friday to Monday). */
export const VICTORY_SUGGESTION_DAYS = 3;
/** Entries kept in `config.victoryHistory`; older ones are dropped when a new one is added. */
export const VICTORY_HISTORY_LIMIT = 30;
export const VICTORY_SUGGESTION_LIMIT = 5;

function dayNumber(dayKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
}

/**
 * Keeps the entry for `date` in step with that day's victory condition: one entry while it is
 * achieved, none while it is not. Other days are left as they are.
 */
export function syncVictoryHistory(
  history: VictoryHistoryEntry[],
  date: string,
  victory: { text: string; done: boolean },
): VictoryHistoryEntry[] {
  const text = victory.text.trim();
  const others = history.filter((entry) => entry.date !== date);
  if (!victory.done || !text) {
    return others.length === history.length ? history : others;
  }
  const current = history.find((entry) => entry.date === date);
  if (current?.text === text && others.length === history.length - 1) return history;
  return [...others, { text, date }].slice(-VICTORY_HISTORY_LIMIT);
}

/** Drops every entry with this text (the × on a suggestion). */
export function removeVictoryHistoryText(
  history: VictoryHistoryEntry[],
  text: string,
): VictoryHistoryEntry[] {
  const target = text.trim();
  const next = history.filter((entry) => entry.text !== target);
  return next.length === history.length ? history : next;
}

/** The conditions achieved in the last days, newest first. v1.8.0 F6: yesterday's unachieved
    condition is no longer offered (nothing unfinished is carried over to a new day). */
export function victorySuggestions(
  config: Pick<AppConfig, "victoryHistory">,
  today: string,
): string[] {
  const todayNumber = dayNumber(today);
  const recent =
    todayNumber === null
      ? []
      : config.victoryHistory
          .map((entry, index) => ({ entry, index, day: dayNumber(entry.date) }))
          .filter(
            (item): item is { entry: VictoryHistoryEntry; index: number; day: number } =>
              item.day !== null &&
              item.day <= todayNumber &&
              todayNumber - item.day <= VICTORY_SUGGESTION_DAYS,
          )
          .sort((a, b) => b.day - a.day || b.index - a.index)
          .map((item) => item.entry.text);

  const suggestions: string[] = [];
  const seen = new Set<string>();
  for (const candidate of recent) {
    const text = candidate.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    suggestions.push(text);
    if (suggestions.length >= VICTORY_SUGGESTION_LIMIT) break;
  }
  return suggestions;
}
