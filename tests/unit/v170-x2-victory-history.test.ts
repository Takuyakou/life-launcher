import { describe, expect, it } from "vitest";
import {
  removeVictoryHistoryText,
  syncVictoryHistory,
  victorySuggestions,
  VICTORY_HISTORY_LIMIT,
} from "../../src/victoryHistory";

describe("V170 X2 victory history", () => {
  it("keeps one entry for the day while its victory condition is achieved", () => {
    const achieved = syncVictoryHistory([], "2026-12-10", { text: " 曲を1つ書く ", done: true });
    expect(achieved).toEqual([{ text: "曲を1つ書く", date: "2026-12-10" }]);

    const renamed = syncVictoryHistory(achieved, "2026-12-10", { text: "2曲書く", done: true });
    expect(renamed).toEqual([{ text: "2曲書く", date: "2026-12-10" }]);

    expect(syncVictoryHistory(renamed, "2026-12-10", { text: "2曲書く", done: false })).toEqual([]);
    expect(syncVictoryHistory(renamed, "2026-12-10", { text: "", done: true })).toEqual([]);
  });

  it("returns the same list when nothing changes", () => {
    const history = [{ text: "曲を1つ書く", date: "2026-12-10" }];
    expect(syncVictoryHistory(history, "2026-12-10", { text: "曲を1つ書く", done: true })).toBe(
      history,
    );
    expect(syncVictoryHistory(history, "2026-12-11", { text: "", done: false })).toBe(history);
    expect(removeVictoryHistoryText(history, "別の文")).toBe(history);
  });

  it("keeps only the newest entries", () => {
    let history: { text: string; date: string }[] = [];
    for (let day = 1; day <= VICTORY_HISTORY_LIMIT + 5; day += 1) {
      const date = `2026-${String(Math.ceil(day / 28)).padStart(2, "0")}-${String(((day - 1) % 28) + 1).padStart(2, "0")}`;
      history = syncVictoryHistory(history, date, { text: `勝利 ${day}`, done: true });
    }
    expect(history).toHaveLength(VICTORY_HISTORY_LIMIT);
    expect(history[history.length - 1]?.text).toBe(`勝利 ${VICTORY_HISTORY_LIMIT + 5}`);
  });

  it("suggests the conditions achieved in the last three days, newest first", () => {
    const victoryHistory = [
      { text: "4日前", date: "2026-12-06" },
      { text: "3日前", date: "2026-12-07" },
      { text: "一昨日", date: "2026-12-08" },
      { text: "昨日", date: "2026-12-09" },
      { text: "壊れた日付", date: "12/09" },
    ];
    expect(victorySuggestions({ victoryHistory }, "2026-12-10")).toEqual([
      "昨日",
      "一昨日",
      "3日前",
    ]);
  });

  // v1.8.0 F6 (利用者 2026-12-10): yesterday's unachieved condition is not offered any more.
  it("offers only achieved conditions and drops repeats", () => {
    const victoryHistory = [
      { text: "曲を1つ書く", date: "2026-12-08" },
      { text: "曲を1つ書く", date: "2026-12-09" },
    ];
    expect(victorySuggestions({ victoryHistory }, "2026-12-10")).toEqual(["曲を1つ書く"]);
  });

  it("removes every entry with the text", () => {
    const history = [
      { text: "曲を1つ書く", date: "2026-12-08" },
      { text: "散歩", date: "2026-12-09" },
      { text: "曲を1つ書く", date: "2026-12-09" },
    ];
    expect(removeVictoryHistoryText(history, "曲を1つ書く")).toEqual([
      { text: "散歩", date: "2026-12-09" },
    ]);
  });
});
