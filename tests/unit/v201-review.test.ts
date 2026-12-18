import { afterEach, describe, expect, test } from "vitest";
import {
  applyLaunchTargets,
  guessedLaunchFromResults,
  launchQuestions,
  guessedLaunchQuestion,
  pathName,
} from "../../src/launchTargets";
import { CSS_URL_PATTERN } from "../../src/cssUrl";
import { dragLeftElement } from "../../src/hooks/dnd/useExternalFileDrop";
import type { ActionResult, AppConfig, LauncherButton } from "../../src/types";

// v2.0.1 (敵対的レビューの直し), the parts that need no window.

function button(id: string, actions: LauncherButton["actions"]): LauncherButton {
  return { id, label: id, actions } as LauncherButton;
}
function config(buttons: LauncherButton[], ids?: Record<string, string>): AppConfig {
  return { buttons, ...(ids ? { launchTargetIds: ids } : {}) } as unknown as AppConfig;
}

const APP = "C:\\PublicDemo\\Apps\\Editor.exe";
const LOOKALIKE = "C:\\PublicDemo\\Apps\\Editor-old.exe";
const SCRIPT = "C:\\PublicDemo\\Scripts\\backup.ps1";
const FOLDER = "C:\\PublicDemo\\Music";
const RENAMED_FOLDER = "C:\\PublicDemo\\05_Music";

describe("H-03 an app or a script found only by a similar name", () => {
  test("is not written back on its own; a folder found the same way still is", () => {
    const value = config([
      button("app", [{ type: "open_app", payload: { path: APP } }]),
      button("script", [{ type: "run_script", payload: { path: SCRIPT } }]),
      button("folder", [{ type: "open_folder", payload: { path: FOLDER } }]),
    ]);
    const applied = applyLaunchTargets(value, [
      { path: APP, relocatedPath: LOOKALIKE, guessed: true },
      { path: SCRIPT, relocatedPath: "C:\\PublicDemo\\Scripts\\backup-old.ps1", guessed: true },
      { path: FOLDER, relocatedPath: RENAMED_FOLDER, guessed: true },
    ]);
    expect(applied.relocated).toBe(1);
    const paths = applied.config.buttons.map((item) => item.actions[0]);
    expect(paths).toEqual([
      { type: "open_app", payload: { path: APP } },
      { type: "run_script", payload: { path: SCRIPT } },
      { type: "open_folder", payload: { path: RENAMED_FOLDER } },
    ]);
  });

  test("asks for each guessed launch, including executable files, without silently repairing them", () => {
    const actions: LauncherButton["actions"] = [
      {type:"open_file", payload: {path: SCRIPT}},
      {type:"open_app", payload: {path: APP}},
    ];
    const results = [SCRIPT, APP].map((path,index) => ({ index, ok:false, message:"", actionType: actions[index]!.type, needsConfirmation:true, relocatedFrom:path, relocatedPath: "new-" + path }));
    expect(launchQuestions(actions, results).map(item => item.from)).toEqual([SCRIPT, APP]);
    const applied = applyLaunchTargets(config([button("scripts", actions)]), [{path: SCRIPT, relocatedPath: "new", guessed:true}]);
    expect(applied.relocated).toBe(0);
  });

  test("an app found by its identity is still written back", () => {
    const value = config([button("app", [{ type: "open_app", payload: { path: APP } }])]);
    const applied = applyLaunchTargets(value, [{ path: APP, relocatedPath: LOOKALIKE }]);
    expect(applied.relocated).toBe(1);
    expect(applied.config.buttons[0].actions[0]).toEqual({
      type: "open_app",
      payload: { path: LOOKALIKE },
    });
  });

  test("a result that waits for the user becomes one question with the new path to open", () => {
    const actions: LauncherButton["actions"] = [
      { type: "open_folder", payload: { path: FOLDER } },
      { type: "open_app", payload: { path: APP, args: ["--new"] } },
    ];
    const results = [
      { index: 0, actionType: "open_folder", ok: true, message: "" },
      {
        index: 1,
        actionType: "open_app",
        ok: false,
        message: "",
        relocatedFrom: APP,
        relocatedPath: LOOKALIKE,
        needsConfirmation: true,
      },
    ] as ActionResult[];
    const guess = guessedLaunchFromResults(actions, results);
    expect(guess).toEqual({
      action: { type: "open_app", payload: { path: LOOKALIKE, args: ["--new"] } },
      from: APP,
      to: LOOKALIKE,
      fileId: null,
    });
    const question = guessedLaunchQuestion(guess!);
    expect(question.message).toContain("「Editor.exe」が見つかりません");
    expect(question.subject).toBe(LOOKALIKE);
    expect(question.initialFocus).toBe("cancel");
  });

  test.each(["pif", "MSC", "jar"])("asks about a guessed .%s file only on request", (extension) => {
    const path = `target.${extension}`;
    const actions: LauncherButton["actions"] = [{ type: "open_file", payload: { path } }];
    const result = {
      index: 0, actionType: "open_file", ok: false, message: "",
      relocatedFrom: path, relocatedPath: `target-old.${extension}`, needsConfirmation: true,
    } as ActionResult;
    expect(launchQuestions(actions, [result])).toHaveLength(1);
    expect(launchQuestions(actions, [{ ...result, needsConfirmation: false }])).toHaveLength(0);
  });

  test("nothing is asked when no result waits, or for a folder", () => {
    const actions: LauncherButton["actions"] = [{ type: "open_folder", payload: { path: FOLDER } }];
    expect(
      guessedLaunchFromResults(actions, [
        { index: 0, actionType: "open_folder", ok: true, message: "" } as ActionResult,
      ]),
    ).toBeNull();
    expect(
      guessedLaunchFromResults(actions, [
        {
          index: 0,
          actionType: "open_folder",
          ok: false,
          message: "",
          relocatedFrom: FOLDER,
          relocatedPath: RENAMED_FOLDER,
          needsConfirmation: true,
        } as ActionResult,
      ]),
    ).toBeNull();
  });

  test("pathName reads Windows and other paths", () => {
    expect(pathName("C:\\a\\b\\run.ps1")).toBe("run.ps1");
    expect(pathName("/srv/demo/run.sh")).toBe("run.sh");
    expect(pathName("C:\\a\\folder\\")).toBe("folder");
  });
});

describe("H-13 launchTargetIds is read only for its own entries", () => {
  test("a path named like an object property does not take a function as its identity", () => {
    const odd = "constructor";
    const value = config([button("x", [{ type: "open_file", payload: { path: odd } }])]);
    const applied = applyLaunchTargets(value, [{ path: odd }]);
    expect(applied.changed).toBe(false);
    expect(applied.config.launchTargetIds).toBeUndefined();
  });

  test("the saved map is a plain object", () => {
    const id = `${"0".repeat(15)}1-${"a".repeat(32)}`;
    const value = config([button("x", [{ type: "open_folder", payload: { path: FOLDER } }])]);
    const applied = applyLaunchTargets(value, [{ path: FOLDER, fileId: id }]);
    expect(Object.getPrototypeOf(applied.config.launchTargetIds)).toBe(Object.prototype);
    expect(applied.config.launchTargetIds).toEqual({ [FOLDER]: id });
  });
});

describe("H-15 url(...) in CSS", () => {
  const found = (css: string) =>
    Array.from(css.matchAll(CSS_URL_PATTERN), (match) => match[1] ?? match[2] ?? match[3] ?? "");

  test("reads the three forms, escapes included", () => {
    expect(
      found(
        `a{background:url("x.png")} b{background:URL( 'y z.png' )} c{background:url(w.png)}` +
          ` d{background:url(a\\ b.png)} e{background:url("q\\"r.png")}`,
      ),
    ).toEqual(["x.png", "y z.png", "w.png", "a\\ b.png", 'q\\"r.png']);
  });

  test("an empty url() is found too", () => {
    expect(found("a{background:url()}")).toEqual([""]);
  });

  test.each([
    ["url( with no end", "url(".repeat(60_000)],
    ["quotes that never close", `url("${"a".repeat(200_000)}`.repeat(2)],
    ["backslashes", `url(${"\\".repeat(200_000)}`],
    ["spaces before nothing", `url(${" ".repeat(200_000)}x`],
  ])("a stylesheet of %s is read quickly", (_name, css) => {
    const started = performance.now();
    found(css);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("H-16 leaving a drop area", () => {
  class FakeNode {
    constructor(private readonly children: FakeNode[] = []) {}
    contains(other: FakeNode): boolean {
      return other === this || this.children.some((child) => child.contains(other));
    }
  }
  const original = (globalThis as { Node?: unknown }).Node;
  afterEach(() => {
    (globalThis as { Node?: unknown }).Node = original;
  });

  test("moving onto a child is not leaving; moving out or to nothing is", () => {
    (globalThis as { Node?: unknown }).Node = FakeNode;
    const child = new FakeNode();
    const area = new FakeNode([child]);
    const outside = new FakeNode();
    const event = (relatedTarget: unknown) =>
      ({ currentTarget: area, relatedTarget }) as unknown as Parameters<typeof dragLeftElement>[0];
    expect(dragLeftElement(event(child))).toBe(false);
    expect(dragLeftElement(event(outside))).toBe(true);
    expect(dragLeftElement(event(null))).toBe(true);
  });
});
