import { describe, expect, test } from "vitest";
import {
  applyLaunchTargets,
  launchTargetPaths,
  relocatedMessage,
  relocationsFromResults,
} from "../../src/launchTargets";
import type { AppConfig, LauncherButton } from "../../src/types";

// v1.8.0 D6: a renamed or moved path is written back to every button that opens it, and the
// identities of the paths the buttons open are kept in launchTargetIds.

const ID_A = `${"0".repeat(15)}1-${"a".repeat(32)}`;
const ID_B = `${"0".repeat(15)}1-${"b".repeat(32)}`;

function button(id: string, actions: LauncherButton["actions"]): LauncherButton {
  return { id, label: id, actions } as LauncherButton;
}

function config(buttons: LauncherButton[], ids?: Record<string, string>): AppConfig {
  return { buttons, ...(ids ? { launchTargetIds: ids } : {}) } as unknown as AppConfig;
}

const music = (path: string) => ({ type: "open_folder", payload: { path } }) as const;

describe("launchTargetPaths", () => {
  test("lists each path a button opens once, not links or the recycle bin", () => {
    const value = config([
      button("a", [
        music("C:\\PublicDemo\\Music"),
        { type: "open_url", payload: { url: "https://x.example" } },
      ]),
      button("b", [
        { type: "open_app", payload: { path: "C:\\PublicDemo\\Apps\\Daw.exe", args: ["-x"] } },
        music("C:\\PublicDemo\\Music"),
        { type: "open_shell_special", payload: { item: "recycle_bin" } },
        music("  "),
      ]),
    ]);
    expect(launchTargetPaths(value)).toEqual([
      "C:\\PublicDemo\\Music",
      "C:\\PublicDemo\\Apps\\Daw.exe",
    ]);
  });
});

describe("applyLaunchTargets", () => {
  test("a moved path is replaced in every button that opens it, once counted", () => {
    const value = config([
      button("a", [music("C:\\PublicDemo\\Music")]),
      button("b", [{ type: "open_app", payload: { path: "C:\\PublicDemo\\Music", args: ["-y"] } }]),
      button("c", [music("C:\\PublicDemo\\Draw")]),
    ]);
    const applied = applyLaunchTargets(value, [
      {
        path: "C:\\PublicDemo\\Music",
        relocatedPath: "C:\\PublicDemo\\05_Music-作曲",
        fileId: ID_A,
      },
      { path: "C:\\PublicDemo\\Draw", fileId: ID_B },
    ]);
    expect(applied.changed).toBe(true);
    expect(applied.relocated).toBe(1);
    expect(applied.config.buttons[0].actions[0]).toEqual(music("C:\\PublicDemo\\05_Music-作曲"));
    expect(applied.config.buttons[1].actions[0]).toEqual({
      type: "open_app",
      payload: { path: "C:\\PublicDemo\\05_Music-作曲", args: ["-y"] },
    });
    expect(applied.config.buttons[2]).toBe(value.buttons[2]);
    expect(applied.config.launchTargetIds).toEqual({
      "C:\\PublicDemo\\05_Music-作曲": ID_A,
      "C:\\PublicDemo\\Draw": ID_B,
    });
  });

  test("nothing new changes nothing; an identity not reported is kept while its path is used", () => {
    const value = config([button("a", [music("C:\\PublicDemo\\Music")])], {
      "C:\\PublicDemo\\Music": ID_A,
    });
    const same = applyLaunchTargets(value, [{ path: "C:\\PublicDemo\\Music", fileId: null }]);
    expect(same.changed).toBe(false);
    expect(same.config).toBe(value);
  });

  test("identities of paths no button opens any more are dropped", () => {
    const value = config([button("a", [music("C:\\PublicDemo\\Music")])], {
      "C:\\PublicDemo\\Music": ID_A,
      "C:\\PublicDemo\\Old": ID_B,
    });
    const applied = applyLaunchTargets(value, [{ path: "C:\\PublicDemo\\Music" }]);
    expect(applied.changed).toBe(true);
    expect(applied.relocated).toBe(0);
    expect(applied.config.launchTargetIds).toEqual({ "C:\\PublicDemo\\Music": ID_A });
    const none = applyLaunchTargets(config([button("a", [])], { "C:\\PublicDemo\\Old": ID_B }), []);
    expect(none.changed).toBe(true);
    expect(none.config.launchTargetIds).toBeUndefined();
  });
});

describe("relocationsFromResults", () => {
  test("only opened actions that moved are written back", () => {
    expect(
      relocationsFromResults([
        { index: 0, actionType: "open_folder", ok: true, message: "" },
        {
          index: 1,
          actionType: "open_folder",
          ok: true,
          message: "",
          relocatedFrom: "C:\\PublicDemo\\Music",
          relocatedPath: "C:\\PublicDemo\\05_Music",
          fileId: ID_A,
        },
        {
          index: 2,
          actionType: "open_file",
          ok: false,
          message: "",
          relocatedFrom: "C:\\PublicDemo\\a.txt",
          relocatedPath: "C:\\PublicDemo\\b.txt",
        },
      ]),
    ).toEqual([
      { path: "C:\\PublicDemo\\Music", relocatedPath: "C:\\PublicDemo\\05_Music", fileId: ID_A },
    ]);
    expect(relocatedMessage(2)).toBe("名前や場所が変わった 2 件を、新しい場所に直しました");
  });
});
