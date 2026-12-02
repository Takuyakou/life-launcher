// V165 PR 3 E2: the pure-function cases from
// tests/e2e/regression/phase81-source-followup.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import {
  completeTodayItemAndPrepareSource,
  completeWishlistAfterToday,
  resolveTodayCompletionSource,
} from "../../src/completionFollowup";
import { createPublicFixture, type VisualQaFixture } from "../e2e/support/fixtures";

// Array.prototype.at is ES2022; tsconfig.vitest.json targets ES2020, so this keeps the same value.
function last<T>(items: T[]): T | undefined {
  return items[items.length - 1];
}

function snapshotCurrentNextStep(fixture: VisualQaFixture, todayIndex = 0) {
  const project = fixture.config.projects[0];
  const nextStep = project.nextStep!;
  const existing = fixture.config.today.items[todayIndex];
  fixture.config.today.items[todayIndex] = {
    text: nextStep.text.trim(),
    done: existing.done,
    sourceKey: `project:${project.id}`,
    ...(nextStep.generationId ? { sourceGenerationId: nextStep.generationId } : {}),
    projectId: project.id,
    ...(nextStep.trigger?.trim() ? { trigger: nextStep.trigger.trim() } : {}),
    ...(nextStep.buttonIds.length ? { buttonIds: [...nextStep.buttonIds] } : {}),
    ...(nextStep.instructionPath
      ? {
          instructionPath: nextStep.instructionPath,
          instructionOpenOnStart: nextStep.instructionOpenOnStart !== false,
        }
      : {}),
    defaultTimerMinutes:
      nextStep.defaultTimerMinutes ?? fixture.config.settings.defaultTimerMinutes,
    shortTimerMinutes: nextStep.shortTimerMinutes ?? fixture.config.settings.shortTimerMinutes,
  };
}

test("Phase 8.1 NextStep Today completion keeps snapshot and project but clears current step", () => {
  const fixture = createPublicFixture();
  snapshotCurrentNextStep(fixture);
  const before = fixture.config;
  const today = before.today.items[0];
  const result = completeTodayItemAndPrepareSource(
    before,
    today.sourceKey!,
    "2026-08-13T10:00:00+09:00",
    "completion-next-step",
  );

  expect(result.source).toMatchObject({
    kind: "nextStep",
    projectId: "sample-learning",
    sourceKey: "project:sample-learning",
  });
  expect(result.config.today.items[0]).toEqual({ ...today, done: true });
  expect(result.config.projects[0].nextStep).toBeUndefined();
  expect(result.config.projects[0].name).toBe(before.projects[0].name);
  expect(result.config.inbox).toEqual(before.inbox);
  expect(last(result.config.sourceCompletions)).toMatchObject({
    id: "completion-next-step",
    sourceType: "nextStep",
    sourceIdentity: "project:sample-learning",
    textSnapshot: today.text,
  });
});

test("Phase 8.1 Wishlist Today completion waits for explicit source decision", () => {
  const before = createPublicFixture().config;
  const wishlist = before.inbox[1];
  before.today.items = [
    {
      text: wishlist.text,
      done: false,
      sourceKey: `wishlist:${wishlist.id}`,
      projectId: wishlist.projectId,
    },
  ];
  const source = resolveTodayCompletionSource(before, before.today.items[0]);
  expect(source).toMatchObject({ kind: "wishlist", itemId: wishlist.id });

  const prepared = completeTodayItemAndPrepareSource(
    before,
    before.today.items[0].sourceKey!,
    "2026-08-13T10:00:00+09:00",
    "unused-until-choice",
  );
  expect(prepared.config.today.items[0].done).toBe(true);
  expect(prepared.config.inbox).toEqual(before.inbox);
  expect(prepared.config.sourceCompletions).toEqual(before.sourceCompletions);

  if (!prepared.source || prepared.source.kind !== "wishlist") {
    throw new Error("Wishlist source was not resolved");
  }
  const completed = completeWishlistAfterToday(
    prepared.config,
    prepared.source,
    before.today.items[0].text,
    "2026-08-13T10:01:00+09:00",
    "completion-wishlist",
  );
  expect(completed?.inbox.some((item) => item.id === wishlist.id)).toBe(false);
  expect(completed?.today.items[0].done).toBe(true);
  expect(last(completed?.sourceCompletions ?? [])).toMatchObject({
    id: "completion-wishlist",
    sourceType: "wishlist",
    sourceIdentity: `wishlist:${wishlist.id}`,
  });
});

test("Phase 8.1 completion uses stable identity and is idempotent for done cards", () => {
  const before = createPublicFixture().config;
  before.inbox = [
    { id: "same-a", text: "同じ文面" },
    { id: "same-b", text: "同じ文面" },
  ];
  before.today.items = [{ text: "同じ文面", done: false, sourceKey: "wishlist:same-b" }];
  const first = completeTodayItemAndPrepareSource(
    before,
    "wishlist:same-b",
    "2026-08-13T10:00:00+09:00",
    "first",
  );
  expect(first.source).toMatchObject({ kind: "wishlist", itemId: "same-b" });
  const second = completeTodayItemAndPrepareSource(
    first.config,
    "wishlist:same-b",
    "2026-08-13T10:01:00+09:00",
    "second",
  );
  expect(second.config).toBe(first.config);
  expect(second.source).toBeNull();
});

test("Phase 8.1 NextStep snapshot guard allows legacy fields and execution-setting edits", () => {
  const fixture = createPublicFixture();
  const today = fixture.config.today.items[0];
  expect(resolveTodayCompletionSource(fixture.config, fixture.config.today.items[0])).toMatchObject(
    {
      kind: "nextStep",
      isCurrentSnapshot: true,
    },
  );

  const changedSettings = structuredClone(fixture.config);
  changedSettings.projects[0].nextStep = {
    ...changedSettings.projects[0].nextStep!,
    trigger: "別のきっかけ",
    buttonIds: ["sample-browser"],
    instructionPath: "C:\\PublicDemo\\other.md",
    instructionOpenOnStart: true,
    defaultTimerMinutes: 36,
    shortTimerMinutes: 7,
  };
  expect(resolveTodayCompletionSource(changedSettings, today)).toMatchObject({
    kind: "nextStep",
    isCurrentSnapshot: true,
  });

  const legacyWithoutProjectId = { ...today, projectId: undefined };
  expect(resolveTodayCompletionSource(fixture.config, legacyWithoutProjectId)).toMatchObject({
    kind: "nextStep",
    isCurrentSnapshot: true,
  });

  const wrongProject = { ...today, projectId: "sample-stretch" };
  expect(resolveTodayCompletionSource(fixture.config, wrongProject)).toMatchObject({
    kind: "nextStep",
    isCurrentSnapshot: false,
  });
});
