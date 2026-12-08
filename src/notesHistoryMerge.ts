import type { NotesHistoryResponse } from "./types";

/**
 * 保存の返事(全部の日)を表示へ入れる。保存した日(`date`)は返事の中身、ほかの日は今の表示にある物
 * (無ければ返事の物)にして、別の日を書きかけの入力を古い中身へ戻さない。
 */
export function mergeSavedNotesDate(
  current: NotesHistoryResponse | null,
  response: NotesHistoryResponse,
  date: string,
): NotesHistoryResponse {
  if (!current) return response;
  return {
    ...response,
    entries: response.entries.map((entry) =>
      entry.date === date ? entry : (current.entries.find((item) => item.date === entry.date) ?? entry),
    ),
  };
}
