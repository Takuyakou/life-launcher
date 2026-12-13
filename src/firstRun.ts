import type { ProjectColorId, ProjectIconId } from "./types";

export type FirstRunExample = {
  projectName: string;
  stepText: string;
  iconId: ProjectIconId;
  colorId: ProjectColorId;
};

export type FirstRunDraft = {
  projectName: string;
  stepText: string;
  example?: FirstRunExample;
};

const reading: FirstRunExample = {
  projectName: "読書",
  stepText: "気になっていた本を1ページ読む",
  iconId: "book",
  colorId: "blue",
};
const tidying: FirstRunExample = {
  projectName: "部屋の片付け",
  stepText: "机の上のものを3つだけ戻す",
  iconId: "home",
  colorId: "amber",
};

export const firstRunExamples: FirstRunExample[] = [
  { projectName: "運動", stepText: "肩をゆっくり10回まわす", iconId: "heart", colorId: "green" },
  tidying,
  reading,
];

export const homeExamples: FirstRunExample[] = [
  reading,
  {
    projectName: "ストレッチ",
    stepText: "肩をゆっくり10回まわす",
    iconId: "heart",
    colorId: "green",
  },
  {
    projectName: "個人開発",
    stepText: "直したいところを1つ書き出す",
    iconId: "code",
    colorId: "violet",
  },
  tidying,
  { projectName: "英語", stepText: "好きな曲の歌詞を1行訳す", iconId: "music", colorId: "blue" },
  { projectName: "日記", stepText: "今日よかったことを1行書く", iconId: "pen", colorId: "green" },
  {
    projectName: "イラスト",
    stepText: "目の前のマグカップを描く",
    iconId: "brush",
    colorId: "violet",
  },
  {
    projectName: "植物の世話",
    stepText: "鉢の土が乾いているか確かめる",
    iconId: "plant",
    colorId: "green",
  },
];

// Only replace a suggestion. Never discard a step the user has written.
export function applyExample(draft: FirstRunDraft, example: FirstRunExample): FirstRunDraft {
  const keep = draft.stepText.trim() && draft.stepText !== draft.example?.stepText;
  return {
    projectName: example.projectName,
    stepText: keep ? draft.stepText : example.stepText,
    example,
  };
}
