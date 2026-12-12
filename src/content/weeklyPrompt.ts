import { buildImportCurrentState } from "../importCurrentState";
import { IMPORT_GUIDELINES } from "./importPrompt";
import type { AppConfig, WeeklyReviewResponse } from "../types";
import {
  buildWeeklyFacts,
  formatWeekRange,
  type WeeklyStaleFact,
} from "../weeklyPlanning";

export const WEEKLY_PROMPT = `Life Launcherを開いたときに、私が迷わず始められる「次の一手」を提案してください。今の相談と、あなたが実際に参照できる最近の会話やメモを使ってください。私が今やりたいと話したことや、途中で止まっていて続きを始めたいことを優先します。私の関心を判断できる情報がなければ「最近、やりたいのに手をつけられていないことは何ですか？」と一度だけ聞き、私の返事を待ってください。

末尾の「登録済み」と照らし合わせて、新しく役立つ行動だけを提案してください。言い換えや、すでに済んだ行動は除きます。新規プロジェクトは最大2件、追加する行動は全体で最大5件です。枠を埋める必要はありません。追加がなければ projects と wishes を両方とも空配列にしてください。
既存プロジェクトの name は完全に同じ表記を使い、color・icon・goal は書かないでください。すでに nextStep がある場合は、それを残して wishes だけを追加してください。空なら、必要な場合だけ nextStep を1件提案してください。既存への追加例は {"name":"写真整理","wishes":["お気に入りの1枚に撮影日を添える"]} です。変化のないプロジェクトは出力しません。

今週の重点を優先してください。先週の記録は、続きを始められる場所を探す手がかりです。時間や回数を評価せず、遅れを取り戻すための課題も足さないでください。

■ 行動の書き方
・新規プロジェクトごとに nextStep を1件。最初の5分で小さな区切りまで進められるように、対象・最初の動作・終わりの目印を短い一文にします。
・例「記事を書く」→「下書きを開き、読者が困っていることを1文で書く」。本人が話していない固有名詞や締切は作らないでください。
・その先にやりたいことがあれば、各プロジェクトの wishes に最大3件。単発の行動は一番外側の wishes に入れます。重複させず、該当しなければ [] にします。
・name、text、wishes の各項目は120文字以内。goal は目指す状態を60文字以内で。自然なきっかけがあれば nextStep に trigger を40文字以内で追加できます。minutes は15〜30の整数、shortMinutes は5です。

${IMPORT_GUIDELINES}

今週の重点と先週の記録
{WEEKLY_FACTS}

登録済み
{CURRENT_STATE}`;

export function buildWeeklyPrompt(
  config: AppConfig,
  weeklyReview: WeeklyReviewResponse | null,
  stale: WeeklyStaleFact[],
): string {
  const range = weeklyReview
    ? formatWeekRange(weeklyReview.previousWeekStart, weeklyReview.previousWeekEnd)
    : "先週";
  // Substitute once so text typed by the user is never interpreted as a placeholder.
  return WEEKLY_PROMPT.replace(/\{(CURRENT_STATE|WEEKLY_FACTS)\}/g, (_, field: string) =>
    field === "CURRENT_STATE"
      ? buildImportCurrentState(config)
      : `先週の事実(${range})\n${buildWeeklyFacts(config, weeklyReview, stale)}`,
  );
}
