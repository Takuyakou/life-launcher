import { expect, test } from "vitest";
import { minuteOwner, updateMinutes } from "../../src/normalMinutes";
import { createFullTodayFixture } from "../e2e/support/fixtures";

function setup() {
  const config = createFullTodayFixture().config;
  const project = config.projects[0]!;
  const step = project.nextStep!;
  const today = config.today.items[0]!;
  config.settings.defaultTimerMinutes = 25;
  step.defaultTimerMinutes = 25;
  today.defaultTimerMinutes = 12;
  return { config, project, step, today, owner: minuteOwner(project, 25) };
}

test("equal personal and global minutes retain separate owners, even after a concurrent global change", () => {
  const { config, owner, step, today } = setup();
  config.settings.defaultTimerMinutes = 30;
  const result = updateMinutes(config, owner, 30)!;
  expect(result.settings).toBe(config.settings);
  expect(result.projects[0]!.nextStep).toEqual({ ...step, defaultTimerMinutes: 30 });
  expect(result.today.items[0]).toEqual({ ...today, defaultTimerMinutes: 30 });
  expect(step.defaultTimerMinutes).toBe(25);
  expect(today.defaultTimerMinutes).toBe(12);
});

test("a draft cannot cross generations, owners or a concurrent change to the same value source", () => {
  const { config, owner, project, step } = setup();
  const original = step.generationId;
  step.generationId = "new";
  expect(updateMinutes(config, owner, 35)).toBeNull();
  step.generationId = original;
  step.defaultTimerMinutes = 20;
  expect(updateMinutes(config, owner, 35)).toBeNull();
  delete step.defaultTimerMinutes;
  expect(updateMinutes(config, owner, 35)).toBeNull();
  const inherited = minuteOwner(project, 25);
  config.settings.defaultTimerMinutes = 40;
  expect(updateMinutes(config, inherited, 35)).toBeNull();
});

test("completed and unrelated snapshots are left intact, ambiguous matches reject the edit", () => {
  const { config, owner, today } = setup();
  expect(updateMinutes(config, owner, 25)).toBe(config);
  config.today.items[2] = { ...today };
  expect(updateMinutes(config, owner, 35)).toBeNull();
  today.done = true;
  config.today.items[2]!.sourceGenerationId = "old";
  const result = updateMinutes(config, owner, 35)!;
  expect(result.today).toEqual(config.today);
  expect(result.projects[0]!.nextStep!.defaultTimerMinutes).toBe(35);
});
