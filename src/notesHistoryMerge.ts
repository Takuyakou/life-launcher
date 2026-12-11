import type { NotesHistoryResponse } from "./types";

/**
 * 保存の返事(全部の日)を表示へ入れる。保存した日(`date`)は返事の中身、ほかの日は今の表示にある物
 * (無ければ返事の物)にして、別の日を書きかけの入力を古い中身へ戻さない。
 */
export function mergeSavedNotesDate(
  current: NotesHistoryResponse | null,
  response: NotesHistoryResponse,
  date: string,
  // v1.8.0 E3 (敵対的レビュー H-17): false when the date was typed in again after this save
  // started. Then the screen keeps what is typed for that date too (the newer save follows).
  newestForDate = true,
): NotesHistoryResponse {
  if (!current) return response;
  return {
    ...response,
    entries: response.entries.map((entry) =>
      entry.date === date && newestForDate
        ? entry
        : (current.entries.find((item) => item.date === entry.date) ?? entry),
    ),
  };
}
