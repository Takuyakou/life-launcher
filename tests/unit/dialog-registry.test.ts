import { describe, expect, test } from "vitest";
import {
  BLOCKING_DIALOGS,
  DISMISS_ORDER,
  SKIP_LINK_BLOCKERS,
  firstOpenDismissible,
  hasOpenDismissible,
  isSkipLinkBlocked,
  type DialogId,
  type DialogOpenMap,
} from "../../src/app/dialogRegistry";

// V170 A0: the order and the two sets are the ones App.tsx (dismissNonCriticalModal /
// hasDismissibleModal) and useFirstRunAndGuidedActions (skipLinkBlocked) had before A0. A later
// change to any of them is a behaviour change and needs a lead decision, not an update here.

const ALL: DialogId[] = [...DISMISS_ORDER, ...BLOCKING_DIALOGS];

function openOnly(...ids: DialogId[]): DialogOpenMap {
  const map = Object.fromEntries(ALL.map((id) => [id, false])) as Record<DialogId, boolean>;
  for (const id of ids) map[id] = true;
  return map;
}

describe("V170 A0 dialog registry", () => {
  test("Escape closes in the order App.tsx used", () => {
    expect([...DISMISS_ORDER]).toEqual([
      "todayPicker",
      "inboxAdd",
      "inboxEdit",
      "helpGuide",
      "settings",
      "drop",
      "sessionEdit",
      "manualSession",
      "buttonEdit",
      "projectEdit",
      "nextStepEdit",
      "completionFollowup",
      "groupRename",
      "groupDraft",
    ]);
  });

  test("the first open one in the order is the one dismissed", () => {
    expect(firstOpenDismissible(openOnly())).toBeNull();
    expect(firstOpenDismissible(openOnly(...ALL))).toBe("todayPicker");
    expect(firstOpenDismissible(openOnly("settings", "helpGuide"))).toBe("helpGuide");
    expect(firstOpenDismissible(openOnly("groupDraft", "groupRename"))).toBe("groupRename");
    expect(firstOpenDismissible(openOnly("nextStepEdit", "completionFollowup"))).toBe(
      "nextStepEdit",
    );
    for (let index = 0; index < DISMISS_ORDER.length; index += 1) {
      const rest = DISMISS_ORDER.slice(index);
      expect(firstOpenDismissible(openOnly(...rest))).toBe(DISMISS_ORDER[index]);
    }
  });

  test("blocking dialogs alone never count as dismissible", () => {
    for (const id of BLOCKING_DIALOGS) {
      expect(hasOpenDismissible(openOnly(id)), id).toBe(false);
      expect(firstOpenDismissible(openOnly(id)), id).toBeNull();
    }
    for (const id of DISMISS_ORDER) {
      expect(hasOpenDismissible(openOnly(id)), id).toBe(true);
    }
  });

  test("the skip link is hidden by the same fifteen dialogs as before", () => {
    expect([...SKIP_LINK_BLOCKERS].sort()).toEqual(
      [
        "buttonEdit",
        "completionPrompt",
        "confirm",
        "drop",
        "earlyStop",
        "groupDraft",
        "groupRename",
        "helpGuide",
        "importDialog",
        "manualSession",
        "projectEdit",
        "sessionEdit",
        "settings",
        "softwareResetChoice",
        "softwareResetProgress",
      ].sort(),
    );
    for (const id of ALL) {
      expect(isSkipLinkBlocked(openOnly(id)), id).toBe(SKIP_LINK_BLOCKERS.has(id));
    }
    // These five close with Escape but keep the skip link.
    for (const id of [
      "todayPicker",
      "inboxAdd",
      "inboxEdit",
      "nextStepEdit",
      "completionFollowup",
    ] as const) {
      expect(isSkipLinkBlocked(openOnly(id)), id).toBe(false);
    }
    expect(isSkipLinkBlocked(openOnly())).toBe(false);
  });
});
