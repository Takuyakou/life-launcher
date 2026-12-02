// V165 PR 3 E2: the pure-function cases from
// tests/e2e/core/phase97-import.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import { buildImportCurrentState } from "../../src/importCurrentState";
import { extractImportJson } from "../../src/importJson";
import { createFullTodayFixture } from "../e2e/support/fixtures";

const IMPORT_JSON = JSON.stringify({
  lifeLauncherImport: 1,
  projects: [
    {
      name: "英語",
      color: "lime",
      goal: "字幕なしで楽しむ",
      nextStep: {
        text: "音声モードで話す",
        trigger: "夕食のあと",
        minutes: 25,
        shortMinutes: 5,
      },
      wishes: ["歌詞を訳す"],
    },
  ],
  wishes: [],
});

test("extracts one import JSON from prose, code fences, and strings", () => {
  const wrapped = `説明です。\n\`\`\`json\n${IMPORT_JSON}\n\`\`\`\n以上です。`;
  expect(extractImportJson(wrapped)).toEqual({ ok: true, json: IMPORT_JSON });
  expect(extractImportJson('{"lifeLauncherImport":1,"wishes":["a } b"]}')).toEqual({
    ok: true,
    json: '{"lifeLauncherImport":1,"wishes":["a } b"]}',
  });
  expect(extractImportJson('{"a":{"b":1}}')).toMatchObject({ ok: false });
  expect(extractImportJson(`${IMPORT_JSON}\n${IMPORT_JSON}`)).toMatchObject({ ok: false });
  expect(extractImportJson("JSONはありません")).toMatchObject({ ok: false });
  expect(extractImportJson(`説明に " が1つだけあります。\n${IMPORT_JSON}`)).toEqual({
    ok: true,
    json: IMPORT_JSON,
  });
});

test("V163-B2 reads an answer whose Markdown copy broke the lines and spaces", () => {
  const expected = {
    lifeLauncherImport: 1,
    projects: [
      {
        name: "英語",
        nextStep: { text: "単語帳を開いて10個読む", minutes: 20, shortMinutes: 5 },
        wishes: ["音声を1本聞く"],
      },
    ],
    wishes: ["机の上を片付ける"],
  };
  // A copied Markdown answer: a hard line break "\" at each line end, &#x20; for the indent,
  // and "\[" "\]" for brackets.
  const br = "\\";
  const broken = [
    `{${br}`,
    `&#x20; "lifeLauncherImport": 1,${br}`,
    `&#x20; "projects": ${br}[${br}`,
    `&#x20;   {${br}`,
    `&#x20;     "name": "英語",${br}`,
    `&#x20;     "nextStep": { "text": "単語帳を開いて10個読む", "minutes": 20, "shortMinutes": 5 },${br}`,
    `&#x20;     "wishes": ${br}["音声を1本聞く"${br}]${br}`,
    `&#x20;   }${br}`,
    `&#x20; ${br}],${br}`,
    `&#x20; "wishes": ${br}["机の上を片付ける"${br}]${br}`,
    "}",
  ].join("\n");
  const result = extractImportJson(broken);
  expect(result.ok).toBe(true);
  if (result.ok) expect(JSON.parse(result.json)).toEqual(expected);

  for (const space of ["&nbsp;", "&NBSP;", "&#32;", "&#160;", "&#xA0;", " ", "﻿"]) {
    const text = `{\n${space}"lifeLauncherImport": 1,\n${space}"wishes": ["机の上を片付ける"]\n}`;
    const read = extractImportJson(text);
    expect(read.ok, JSON.stringify(space)).toBe(true);
    if (read.ok) {
      expect(JSON.parse(read.json)).toEqual({ lifeLauncherImport: 1, wishes: ["机の上を片付ける"] });
    }
  }
});

test("V163-B2 never rewrites the text inside JSON strings", () => {
  // The fallback runs (the JSON is broken outside strings), but the strings keep
  // &#x20; and backslashes exactly as written.
  const br = "\\";
  const text = `{${br}\n&#x20;"lifeLauncherImport": 1,${br}\n&#x20;"wishes": ["a&#x20;b", "c${br}${br}d", "e${br}${br}${br}n"]\n}`;
  const result = extractImportJson(text);
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(JSON.parse(result.json).wishes).toEqual(["a&#x20;b", `c${br}d`, `e${br}\n`]);
  }
  // A correct answer is read as it is, entities in strings included.
  const clean = '{"lifeLauncherImport":1,"wishes":["&nbsp;そのまま"]}';
  expect(extractImportJson(clean)).toEqual({ ok: true, json: clean });
});

test("builds the current state without empty lines or a missing color", () => {
  const fixture = createFullTodayFixture();
  const config = structuredClone(fixture.config);
  config.projects = [
    { id: "plain", name: "色なし" },
    {
      id: "full",
      name: "全部あり",
      colorId: "blue",
      northStar: "目指すこと",
      nextStep: {
        text: "次にやる",
        buttonIds: [],
        defaultTimerMinutes: 25,
        shortTimerMinutes: 5,
      },
    },
  ];
  config.inbox = [
    { id: "wish-full", text: "やりたい1", projectId: "full" },
    { id: "wish-plain", text: "やりたい2", projectId: "plain" },
    { id: "wish-none", text: "プロジェクトなし" },
  ];
  expect(buildImportCurrentState(config)).toBe(
    [
      "色なし",
      "やりたいこと: やりたい2",
      "全部あり(色: blue)",
      "目標: 目指すこと",
      "次の一手: 次にやる",
      "やりたいこと: やりたい1",
      "プロジェクトなしのやりたいこと: プロジェクトなし",
    ].join("\n"),
  );
});
