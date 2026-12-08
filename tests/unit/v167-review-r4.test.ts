import { describe, expect, test } from "vitest";
import { bottomRightMiniPosition, isMiniPositionInMonitor } from "../../src/app/miniWindow";
import { normalizedDictionaryOrder, replaceVisibleOrder } from "../../src/components/dictionary/dictionaryTileReorder";
import { extractImportJson } from "../../src/importJson";
import {
  groupWishlistForDisplay,
  reorderWishlistGroups,
  wishlistPromotionExecution,
} from "../../src/nextStepWishlist";
import { searchOverlayButtons } from "../../src/overlayPages";
import { prepareProjectDeletion } from "../../src/projectDeletion";
import type { InboxItem, LauncherButton, LauncherProject } from "../../src/types";
import { createPublicFixture } from "../e2e/support/fixtures";

// V167 R4: the pure parts of the sources / dictionary / sidebar / mini fixes.

function button(id: string, extra: Partial<LauncherButton> = {}): LauncherButton {
  return {
    id,
    label: id,
    showInSidebar: false,
    showInOverlay: true,
    aliases: [],
    actions: [{ type: "open_app", payload: { path: `C:\\Synthetic\\Apps\\${id}.exe` } }],
    ...extra,
  };
}

describe("R4-1 wishlistPromotionExecution", () => {
  const project = (extra: Partial<LauncherProject>): LauncherProject => ({
    ...createPublicFixture().config.projects[0],
    nextStep: undefined,
    legacyNextStepSettings: undefined,
    ...extra,
  });

  test("the item's own buttons and instruction come first, the rest from the earlier settings", () => {
    const item: InboxItem = {
      id: "w1",
      text: "やりたいこと",
      buttonIds: ["item-button"],
      instructionPath: "C:\\Instructions\\item.html",
      instructionOpenOnStart: false,
    };
    const withLegacy = project({
      legacyNextStepSettings: {
        buttonIds: ["old-button"],
        defaultTimerMinutes: 30,
        shortTimerMinutes: 5,
        expandTimerOnStart: true,
        startNoteTemplate: "メモ",
        instructionPath: "C:\\Instructions\\old.html",
        instructionOpenOnStart: true,
      },
    });
    expect(wishlistPromotionExecution(item, withLegacy)).toEqual({
      buttonIds: ["item-button"],
      defaultTimerMinutes: 30,
      shortTimerMinutes: 5,
      expandTimerOnStart: true,
      startNoteTemplate: "メモ",
      instructionPath: "C:\\Instructions\\item.html",
      instructionOpenOnStart: false,
    });
    // An item with nothing of its own takes the earlier buttons and instruction too.
    expect(wishlistPromotionExecution({ id: "w2", text: "何もなし" }, withLegacy)).toMatchObject({
      buttonIds: ["old-button"],
      instructionPath: "C:\\Instructions\\old.html",
      instructionOpenOnStart: true,
    });
    // No project yet, or a project that already has a next step: nothing from the earlier settings.
    expect(wishlistPromotionExecution({ id: "w3", text: "未分類" })).toEqual({ buttonIds: [] });
    expect(
      wishlistPromotionExecution(
        { id: "w4", text: "x" },
        { ...withLegacy, nextStep: createPublicFixture().config.projects[0].nextStep },
      ),
    ).toEqual({ buttonIds: [] });
  });
});

describe("R4-3 findImportJson", () => {
  const answer = '{"lifeLauncherImport": 1, "projects": []}';

  test("an unclosed { before the answer does not hide it", () => {
    expect(extractImportJson(`まず {これを考えます\n${answer}`)).toEqual({ ok: true, json: answer });
    expect(extractImportJson(`{ { 二つ \n ${answer} \n`)).toEqual({ ok: true, json: answer });
  });
});

describe("R4-5 reorderWishlistGroups", () => {
  test("a group moved before 未分類 follows the order shown on screen", () => {
    const config = structuredClone(createPublicFixture().config);
    const first = config.projects[0];
    const second = { ...first, id: "project-second", name: "二番目", nextStep: undefined };
    config.projects = [first, second];
    config.inbox = [
      { id: "u1", text: "未分類の項目" },
      { id: "a1", text: "A の項目", projectId: first.id },
      { id: "b1", text: "B の項目", projectId: second.id },
    ];
    const moved = reorderWishlistGroups(config, `project:${second.id}`, "unassigned", "before");
    expect(groupWishlistForDisplay(moved).map((group) => group.name)).toEqual([
      first.name,
      second.name,
      "未分類",
    ]);
  });
});

describe("R4-6 prepareProjectDeletion (complete)", () => {
  test("the wishlist item a next step came from is not recorded a second time", () => {
    const config = structuredClone(createPublicFixture().config);
    const project = config.projects[0];
    config.today = { ...config.today, items: [] };
    config.sourceCompletions = [];
    config.inbox = [
      { id: "from-step", text: "次の一手にしたもの", projectId: project.id },
      { id: "keep-1", text: "残り 1", projectId: project.id },
      { id: "keep-2", text: "残り 2", projectId: project.id },
    ];
    project.nextStep = { ...project.nextStep!, sourceWishlistId: "from-step" };
    let id = 0;
    const next = prepareProjectDeletion(config, project.id, "complete", {
      completedAt: "2026-12-08T00:00:00.000Z",
      createId: () => `completion-${(id += 1)}`,
    });
    expect(next?.inbox).toEqual([]);
    expect(next?.sourceCompletions.map((completion) => completion.sourceType)).toEqual([
      "nextStep",
      "wishlist",
      "wishlist",
    ]);
    expect(next?.sourceCompletions.map((completion) => completion.textSnapshot)).toEqual([
      project.nextStep.text.trim(),
      "残り 1",
      "残り 2",
    ]);
  });
});

describe("R4-7 normalizedDictionaryOrder", () => {
  test("a button added after the saved order keeps its place when the visible order changes", () => {
    const buttons = [button("a"), button("b"), button("c"), button("d")];
    const order = normalizedDictionaryOrder(buttons, ["a", "b", "c"]);
    expect(order).toEqual(["a", "b", "c", "d"]);
    expect(replaceVisibleOrder(order, ["a", "b", "c", "d"], ["d", "a", "b", "c"])).toEqual([
      "d",
      "a",
      "b",
      "c",
    ]);
  });

  test("without a saved order it is the dictionary buttons in config order; stale ids are dropped", () => {
    const buttons = [button("a"), button("b", { showInOverlay: false }), button("c")];
    expect(normalizedDictionaryOrder(buttons)).toEqual(["a", "c"]);
    expect(normalizedDictionaryOrder(buttons, ["gone", "c", "c", "a"])).toEqual(["c", "a"]);
  });
});

describe("R4-8 searchOverlayButtons includeSidebarOnly", () => {
  const buttons = [
    button("dict", { label: "辞書にある" }),
    button("side", { label: "サイドだけ", showInOverlay: false, showInSidebar: true }),
    button("none", { label: "どこにも出ない", showInOverlay: false, showInSidebar: false }),
  ];

  test("the sidebar-only button is found with the option and not without it", () => {
    expect(searchOverlayButtons(buttons, [], "サイドだけ").map((item) => item.id)).toEqual([]);
    expect(
      searchOverlayButtons(buttons, [], "サイドだけ", undefined, { includeSidebarOnly: true }).map(
        (item) => item.id,
      ),
    ).toEqual(["side"]);
    expect(
      searchOverlayButtons(buttons, [], "どこにも", undefined, { includeSidebarOnly: true }),
    ).toEqual([]);
  });
});

describe("R4-10 mini window on a scaled display", () => {
  const monitor = (scaleFactor: number) =>
    ({
      scaleFactor,
      workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1040 } },
    }) as unknown as Parameters<typeof bottomRightMiniPosition>[0];

  test("the bottom right position leaves room for the scaled window", () => {
    expect(bottomRightMiniPosition(monitor(1.5))).toEqual({ x: 1386, y: 836 });
    expect(bottomRightMiniPosition(monitor(1))).toEqual({ x: 1564, y: 904 });
    expect(bottomRightMiniPosition(monitor(0))).toEqual({ x: 1564, y: 904 });
  });

  test("a saved position that only fits at scale 1 is outside at 1.5", () => {
    expect(isMiniPositionInMonitor({ x: 1500, y: 0 }, monitor(1))).toBe(true);
    expect(isMiniPositionInMonitor({ x: 1500, y: 0 }, monitor(1.5))).toBe(false);
  });
});
