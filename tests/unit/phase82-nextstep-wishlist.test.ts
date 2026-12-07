// V165 PR 3 E2: the pure-function cases from
// tests/e2e/regression/phase82-nextstep-wishlist.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import {
  groupWishlist,
  prepareNextStepRemoval,
  prepareNextStepReplacement,
  prepareWishlistPromotion,
  reorderWishlistGroups,
  wishlistGroupKey,
} from "../../src/nextStepWishlist";
import type { AppConfig, LauncherNextStep } from "../../src/types";
import { createPublicFixture } from "../e2e/support/fixtures";

// Array.prototype.at is ES2022; tsconfig.vitest.json targets ES2020, so this keeps the same value.
function last<T>(items: T[]): T | undefined {
  return items[items.length - 1];
}

function replacementFixture(): {
  config: AppConfig;
  current: LauncherNextStep;
  promoted: LauncherNextStep;
} {
  const config = structuredClone(createPublicFixture().config);
  const project = config.projects[0];
  const current: LauncherNextStep = {
    ...project.nextStep!,
    text: "古い次の一手",
    defaultTimerMinutes: 41,
    shortTimerMinutes: 7,
    buttonIds: ["legacy-button"],
    instructionPath: "C:\\Instructions\\old.html",
    updatedAt: "2026-09-01T00:00:00.000Z",
  };
  project.nextStep = current;
  config.inbox = [
    { id: "wish-promote", text: "新しい次の一手", projectId: project.id },
    { id: "wish-keep", text: "残るやりたいこと", projectId: project.id },
  ];
  const promoted: LauncherNextStep = {
    generationId: "next-promoted",
    text: "新しい次の一手",
    defaultTimerMinutes: 25,
    shortTimerMinutes: 5,
    buttonIds: [],
    updatedAt: "2026-09-14T00:00:00.000Z",
  };
  return { config, current, promoted };
}

test("v1.3 Wishlist groups follow their own inbox order", () => {
  const config = structuredClone(createPublicFixture().config);
  const first = config.projects[0];
  const second = { ...first, id: "project-second", name: "二番目", nextStep: undefined };
  config.projects = [first, second];
  config.inbox = [
    { id: "second-1", text: "同じ文言", projectId: second.id },
    { id: "first-1", text: "同じ文言", projectId: first.id },
    { id: "orphan-1", text: "孤立", projectId: "missing-project" },
    { id: "first-2", text: "同じ文言", projectId: first.id },
    { id: "unassigned-1", text: "未分類" },
  ];

  const groups = groupWishlist(config);
  expect(groups.map((group) => group.name)).toEqual([second.name, first.name, "未分類"]);
  expect(groups[0].items.map(({ item }) => item.id)).toEqual(["second-1"]);
  expect(groups[1].items.map(({ item }) => item.id)).toEqual(["first-1", "first-2"]);
  expect(groups[2].items.map(({ item }) => item.id)).toEqual(["orphan-1", "unassigned-1"]);
  expect(wishlistGroupKey(config.inbox[2], new Set(config.projects.map(({ id }) => id)))).toBe(
    "unassigned",
  );
});

test("v1.3 Wishlist group reorder preserves item order without changing Project order", () => {
  const config = structuredClone(createPublicFixture().config);
  const first = config.projects[0];
  const second = { ...first, id: "project-second", name: "二番目", nextStep: undefined };
  config.projects = [first, second];
  config.inbox = [
    { id: "first-1", text: "一番目A", projectId: first.id },
    { id: "first-2", text: "一番目B", projectId: first.id },
    { id: "second-1", text: "二番目A", projectId: second.id },
    { id: "none-1", text: "未分類" },
  ];
  const result = reorderWishlistGroups(
    config,
    `project:${second.id}`,
    `project:${first.id}`,
    "before",
  );

  expect(groupWishlist(result).map(({ key }) => key)).toEqual([
    `project:${second.id}`,
    `project:${first.id}`,
    "unassigned",
  ]);
  expect(result.inbox.map(({ id }) => id)).toEqual(["second-1", "first-1", "first-2", "none-1"]);
  expect(result.projects.map(({ id }) => id)).toEqual([first.id, second.id]);
});

test("P82-01 returning the previous NextStep is atomic and strips execution payload", () => {
  const { config, current, promoted } = replacementFixture();
  const todayBefore = structuredClone(config.today);
  const completionsBefore = structuredClone(config.sourceCompletions);

  const result = prepareNextStepReplacement(config, {
    projectId: config.projects[0].id,
    nextStep: promoted,
    expectedCurrent: current,
    choice: "return",
    promotedWishlistId: "wish-promote",
    completedAt: "2026-09-14T01:00:00.000Z",
    createId: () => "returned-stable-id",
  });

  expect(result.projects[0].nextStep).toEqual({
    ...promoted,
    sourceWishlistId: "wish-promote",
  });
  expect(result.inbox.map(({ id }) => id)).toEqual([
    "wish-promote",
    "wish-keep",
    "returned-stable-id",
  ]);
  expect(result.inbox[2]).toEqual({
    id: "returned-stable-id",
    text: current.text,
    projectId: config.projects[0].id,
  });
  expect(result.today).toEqual(todayBefore);
  expect(result.sourceCompletions).toEqual(completionsBefore);
  expect(config.inbox.map(({ id }) => id)).toEqual(["wish-promote", "wish-keep"]);
});

test("v1.3 Wishlist drop promotion returns the old NextStep and preserves unrelated state", () => {
  const { config, current, promoted } = replacementFixture();
  const todayBefore = structuredClone(config.today);
  const completionsBefore = structuredClone(config.sourceCompletions);
  const result = prepareWishlistPromotion(config, {
    wishlistId: "wish-promote",
    projectId: config.projects[0].id,
    nextStep: promoted,
    expectedCurrent: current,
    createId: () => "returned-from-drop",
  });

  expect(result.projects[0].nextStep).toEqual({
    ...promoted,
    sourceWishlistId: "wish-promote",
  });
  expect(result.inbox.map(({ id }) => id)).toEqual([
    "wish-promote",
    "wish-keep",
    "returned-from-drop",
  ]);
  expect(result.inbox[2]).toEqual({
    id: "returned-from-drop",
    text: current.text,
    projectId: config.projects[0].id,
  });
  expect(result.today).toEqual(todayBefore);
  expect(result.sourceCompletions).toEqual(completionsBefore);
});

test("P82-01 completing the previous NextStep records history without returning it", () => {
  const { config, current, promoted } = replacementFixture();
  const result = prepareNextStepReplacement(config, {
    projectId: config.projects[0].id,
    nextStep: promoted,
    expectedCurrent: current,
    choice: "complete",
    promotedWishlistId: "wish-promote",
    completedAt: "2026-09-14T01:00:00.000Z",
    createId: () => "completion-stable-id",
  });

  expect(result.inbox.map(({ id }) => id)).toEqual(["wish-promote", "wish-keep"]);
  expect(last(result.sourceCompletions)).toMatchObject({
    id: "completion-stable-id",
    sourceType: "nextStep",
    sourceIdentity: `project:${config.projects[0].id}`,
    textSnapshot: current.text,
    completedAt: "2026-09-14T01:00:00.000Z",
  });
});

test("P82-01 refuses stale replacement snapshots and missing promoted sources", () => {
  const { config, current, promoted } = replacementFixture();
  const input = {
    projectId: config.projects[0].id,
    nextStep: promoted,
    expectedCurrent: { ...current, text: "stale" },
    choice: "return" as const,
    promotedWishlistId: "wish-promote",
    completedAt: "2026-09-14T01:00:00.000Z",
    createId: () => "unused",
  };
  expect(() => prepareNextStepReplacement(config, input)).toThrow(
    "現在の次の一手が変更されたため、内容を確認し直してください",
  );
  expect(() =>
    prepareNextStepReplacement(config, {
      ...input,
      expectedCurrent: current,
      promotedWishlistId: "missing",
    }),
  ).toThrow("元のやりたいことが見つかりません");
});

test("v1.3 removing a NextStep can return it to Wishlist without touching Today or history", () => {
  const config = structuredClone(createPublicFixture().config);
  const project = config.projects[0];
  const today = structuredClone(config.today);
  const completions = structuredClone(config.sourceCompletions);
  const result = prepareNextStepRemoval(config, {
    projectId: project.id,
    expectedCurrent: project.nextStep!,
    choice: "return",
    createId: () => "returned-next-step",
  });

  expect(result.projects[0].nextStep).toBeUndefined();
  expect(last(result.inbox)).toEqual({
    id: "returned-next-step",
    text: project.nextStep?.text,
    projectId: project.id,
  });
  expect(result.today).toEqual(today);
  expect(result.sourceCompletions).toEqual(completions);
  expect(config.projects[0].nextStep).toBeDefined();

  const deleted = prepareNextStepRemoval(config, {
    projectId: project.id,
    expectedCurrent: project.nextStep!,
    choice: "delete",
    createId: () => "unused",
  });
  expect(deleted.projects[0].nextStep).toBeUndefined();
  expect(deleted.inbox).toEqual(config.inbox);
});

test("P84 removing a Wishlist-backed NextStep does not duplicate its retained source", () => {
  const config = structuredClone(createPublicFixture().config);
  const project = config.projects[0];
  const retained = config.inbox.find((item) => item.projectId === project.id)!;
  project.nextStep = {
    ...project.nextStep!,
    sourceWishlistId: retained.id,
  };

  const result = prepareNextStepRemoval(config, {
    projectId: project.id,
    expectedCurrent: project.nextStep,
    choice: "return",
    createId: () => "must-not-be-created",
  });

  expect(result.projects[0].nextStep).toBeUndefined();
  expect(result.inbox).toEqual(config.inbox);
  expect(result.inbox.some(({ id }) => id === "must-not-be-created")).toBe(false);
});
