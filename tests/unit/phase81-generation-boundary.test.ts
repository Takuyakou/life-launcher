// V165 PR 3 E2: the pure-function cases from
// tests/e2e/core/phase81-generation-boundary.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import { completeTodayItemAndPrepareSource } from "../../src/completionFollowup";
import { earlyCompletionItem } from "../../src/earlyCompletion";
import {
  resnapshotSource,
  sourceLockedByUnfinishedToday,
  unfinishedTodayUsesSource,
} from "../../src/sourceEdit";
import { createPublicFixture, type VisualQaFixture } from "../e2e/support/fixtures";

const PROJECT_KEY = "project:sample-learning";

// Array.prototype.at is ES2022; tsconfig.vitest.json targets ES2020, so this keeps the same value.
function last<T>(items: T[]): T | undefined {
  return items[items.length - 1];
}

function replacementFixture(sameText = false): VisualQaFixture {
  const fixture = createPublicFixture();
  const project = fixture.config.projects[0];
  const oldText = "世代Aの一手";
  project.nextStep = {
    ...project.nextStep!,
    text: sameText ? oldText : "世代Bの一手",
    generationId: "gen-b",
    defaultTimerMinutes: 1,
    shortTimerMinutes: 1,
  };
  fixture.config.today.items = [
    {
      text: oldText,
      done: false,
      sourceKey: PROJECT_KEY,
      sourceGenerationId: "gen-a",
      projectId: project.id,
      defaultTimerMinutes: 1,
      shortTimerMinutes: 1,
    },
  ];
  fixture.doNowCandidates = [
    { projectId: project.id, reason: "manualOrder", restartEligible: false },
  ];
  return fixture;
}

test("generation boundary: editing B does not resnapshot adopted A", () => {
  const previous = replacementFixture().config;
  const oldToday = structuredClone(previous.today.items[0]);
  const next = structuredClone(previous);
  next.projects[0].nextStep!.text = "編集後の世代B";

  const result = resnapshotSource(previous, next, PROJECT_KEY);

  expect(result.projects[0].nextStep?.text).toBe("編集後の世代B");
  expect(result.today.items[0]).toEqual(oldToday);
});

test("source lock follows unfinished stable identity and exact NextStep generation", () => {
  const config = replacementFixture().config;
  expect(unfinishedTodayUsesSource(config, PROJECT_KEY, "gen-a")).toBe(true);
  expect(sourceLockedByUnfinishedToday(config, PROJECT_KEY)).toBe(false);

  config.projects[0].nextStep!.generationId = "gen-a";
  expect(sourceLockedByUnfinishedToday(config, PROJECT_KEY)).toBe(true);

  config.today.items[0].done = true;
  expect(sourceLockedByUnfinishedToday(config, PROJECT_KEY)).toBe(false);
});

test("source lock does not match same-text Wishlist with another stable id", () => {
  const config = createPublicFixture().config;
  config.inbox.push({ id: "same-a", text: "同じ文" }, { id: "same-b", text: "同じ文" });
  config.today.items = [{ text: "同じ文", done: false, sourceKey: "wishlist:same-a" }];

  expect(sourceLockedByUnfinishedToday(config, "wishlist:same-a")).toBe(true);
  expect(sourceLockedByUnfinishedToday(config, "wishlist:same-b")).toBe(false);
});

test("generation boundary: same-text A completion leaves B and history unchanged", () => {
  const config = replacementFixture(true).config;
  const result = completeTodayItemAndPrepareSource(
    config,
    PROJECT_KEY,
    "2026-08-13T10:00:00+09:00",
    "must-not-be-used",
  );

  expect(result.source).toMatchObject({ kind: "nextStep", isCurrentSnapshot: false });
  expect(result.config.today.items[0]).toEqual({ ...config.today.items[0], done: true });
  expect(result.config.projects[0].nextStep).toEqual(config.projects[0].nextStep);
  expect(result.config.sourceCompletions).toEqual(config.sourceCompletions);
});

test("generation boundary: Do Now B cannot select A for early completion", () => {
  const config = replacementFixture().config;
  const project = config.projects[0];

  expect(
    earlyCompletionItem(
      config.today.items,
      {
        sourceId: project.id,
        sourceGenerationId: "gen-b",
        projectId: project.id,
        targetMinutes: 25,
      },
      300,
    ),
  ).toBeUndefined();
  expect(
    earlyCompletionItem(
      config.today.items,
      {
        sourceId: `today:${PROJECT_KEY}`,
        sourceGenerationId: "gen-a",
        projectId: project.id,
        targetMinutes: 25,
      },
      60,
    ),
  ).toBe(config.today.items[0]);
});

test("generation boundary: unmarked legacy source still completes and resnapshots", () => {
  const config = createPublicFixture().config;
  const project = config.projects[0];
  delete project.nextStep!.generationId;
  config.today.items = [
    {
      text: project.nextStep!.text,
      done: false,
      sourceKey: `project:${project.id}`,
      projectId: project.id,
    },
  ];
  const edited = structuredClone(config);
  edited.projects[0].nextStep!.text = "legacy edit";
  const resnapshotted = resnapshotSource(config, edited, PROJECT_KEY);
  expect(resnapshotted.today.items[0].text).toBe("legacy edit");
  expect(resnapshotted.today.items[0].sourceGenerationId).toBeUndefined();

  const completed = completeTodayItemAndPrepareSource(
    resnapshotted,
    PROJECT_KEY,
    "2026-08-13T10:00:00+09:00",
    "legacy-completion",
  );
  expect(completed.config.projects[0].nextStep).toBeUndefined();
  expect(last(completed.config.sourceCompletions)?.id).toBe("legacy-completion");
});
