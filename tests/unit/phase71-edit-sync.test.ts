// V165 PR 3 E2: the pure-function cases from
// tests/e2e/regression/phase71-edit-sync.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import { canonicalSourceKey, resnapshotSource, timerSourceKey } from "../../src/sourceEdit";
import { createPublicFixture } from "../e2e/support/fixtures";

function seed() {
  const f = createPublicFixture();
  const p = f.config.projects[0];
  f.config.inbox = [
    { id: "p71-w1", text: "同じ文" },
    { id: "p71-w2", text: "同じ文" },
  ];
  f.config.today.items = [
    {
      sourceKey: `project:${p.id}`,
      projectId: p.id,
      text: p.nextStep!.text,
      done: false,
      shortTimerMinutes: 3,
      defaultTimerMinutes: 25,
    },
    {
      sourceKey: "wishlist:p71-w1",
      text: "同じ文",
      done: true,
      shortTimerMinutes: 5,
      defaultTimerMinutes: 25,
    },
  ];
  return f;
}

test("P71 matrix preserves identity/history and clears removed snapshot fields", () => {
  const before = seed().config;
  const p = before.projects[0];
  const key = `project:${p.id}`;
  const updated = structuredClone(before);
  updated.projects[0].nextStep = {
    ...updated.projects[0].nextStep!,
    text: "更新",
    trigger: "合図",
    buttonIds: ["sample-documents"],
    shortTimerMinutes: 2,
    defaultTimerMinutes: 40,
  };
  const first = resnapshotSource(before, updated, key);
  expect(first.today.items[0]).toMatchObject({
    text: "更新",
    trigger: "合図",
    shortTimerMinutes: 2,
    defaultTimerMinutes: 40,
    buttonIds: ["sample-documents"],
    sourceKey: key,
    done: false,
  });
  expect(first.today.items[0].instructionPath).toBe(p.nextStep!.instructionPath);
  const next = structuredClone(first);
  delete next.projects[0].nextStep!.instructionPath;
  delete next.projects[0].nextStep!.trigger;
  next.projects[0].nextStep!.buttonIds = [];
  const result = resnapshotSource(first, next, key);
  expect(result.today.items[0].instructionPath).toBeUndefined();
  expect(result.today.items[0].instructionOpenOnStart).toBeUndefined();
  expect(result.today.items[0].trigger).toBeUndefined();
  expect(result.today.items[0].buttonIds).toBeUndefined();
  expect(result.today.items[1]).toEqual(before.today.items[1]);
  expect(result.sourceCompletions).toEqual(before.sourceCompletions);
  expect(result.today.date).toBe(before.today.date);
  expect(timerSourceKey(before, p.id)).toBe(key);
  expect(timerSourceKey(before, `today:${key}`)).toBe(key);
  expect(canonicalSourceKey(before, "wishlist:none:同じ文")).toBeNull();
  expect(canonicalSourceKey(before, "legacy:unknown")).toBeNull();
  const legacy = structuredClone(before);
  legacy.inbox = legacy.inbox.slice(0, 1);
  legacy.today.items[1].sourceKey = "wishlist:none:同じ文";
  expect(() => resnapshotSource(legacy, legacy, "wishlist:p71-w1")).toThrow("旧形式");
});

test("P71 Wishlist identity, relink, done and no-linked case", () => {
  const before = seed().config;
  const next = structuredClone(before);
  next.inbox[0] = { ...next.inbox[0], text: "新しい文", projectId: next.projects[0].id };
  next.projects[0].nextStep!.shortTimerMinutes = 2;
  const result = resnapshotSource(before, next, "wishlist:p71-w1");
  expect(result.today.items[1]).toMatchObject({
    text: "新しい文",
    done: true,
    sourceKey: "wishlist:p71-w1",
    shortTimerMinutes: 2,
    projectId: next.projects[0].id,
  });
  expect(result.inbox[1]).toEqual(before.inbox[1]);
  expect(resnapshotSource(before, next, "wishlist:p71-w2")).toBe(next);
  const duplicate = structuredClone(before);
  duplicate.today.items.push({ ...duplicate.today.items[0] });
  expect(() => resnapshotSource(duplicate, duplicate, duplicate.today.items[0].sourceKey!)).toThrow();
});
