import { describe, expect, test } from "vitest";
import { searchOverlayButtons } from "../../src/overlayPages";
import type { LauncherButton, OverlayPage } from "../../src/types";

// V165 PR 3.12: the dictionary search (also the buttons in the main search).
// The same comparison as the main search, words split by spaces, the opened file or site, and
// the best match first because Enter opens the first result.

const pages: OverlayPage[] = [{ id: "music", name: "作曲" }];

function button(
  id: string,
  label: string,
  extra: Partial<LauncherButton> = {},
  target: LauncherButton["actions"][number] = {
    type: "open_app",
    payload: { path: `C:\\Synthetic\\Apps\\${id}.exe` },
  },
): LauncherButton {
  return {
    id,
    label,
    showInSidebar: false,
    showInOverlay: true,
    aliases: [],
    actions: [target],
    ...extra,
  };
}

const ids = (found: LauncherButton[]) => found.map((item) => item.id);

describe("searchOverlayButtons", () => {
  test("full and half width, upper and lower case, hiragana and katakana are the same", () => {
    const buttons = [button("aws", "AWS SAA問題集"), button("sono", "ソノフィールド")];
    expect(ids(searchOverlayButtons(buttons, pages, "ＡＷＳ"))).toEqual(["aws"]);
    expect(ids(searchOverlayButtons(buttons, pages, "aws"))).toEqual(["aws"]);
    expect(ids(searchOverlayButtons(buttons, pages, "そのふぃ"))).toEqual(["sono"]);
    expect(ids(searchOverlayButtons(buttons, pages, "ﾌｨｰﾙﾄﾞ"))).toEqual(["sono"]);
  });

  test("every word split by spaces (also a full-width space) must be found", () => {
    const buttons = [
      button("fl", "FL Studio", { overlayPageId: "music" }),
      button("notes", "Music Notes", { overlayPageId: "music" }),
      button("other", "Studio Memo"),
    ];
    expect(ids(searchOverlayButtons(buttons, pages, "studio 作曲"))).toEqual(["fl"]);
    expect(ids(searchOverlayButtons(buttons, pages, "studio　作曲"))).toEqual(["fl"]);
    expect(ids(searchOverlayButtons(buttons, pages, "music notes"))).toEqual(["notes"]);
  });

  test("finds the file or folder name and the site an item opens", () => {
    const buttons = [
      button("suno", "AI Music", {}, { type: "open_url", payload: { url: "https://www.suno.com/create/" } }),
      button("todo", "やる事", {}, { type: "open_folder", payload: { path: "C:\\Synthetic\\Tasks\\" } }),
      button("score", "譜面", {}, { type: "open_file", payload: { path: "C:\\Synthetic\\Scores\\etude.mid" } }),
    ];
    expect(ids(searchOverlayButtons(buttons, pages, "suno.com"))).toEqual(["suno"]);
    expect(ids(searchOverlayButtons(buttons, pages, "create"))).toEqual(["suno"]);
    expect(ids(searchOverlayButtons(buttons, pages, "tasks"))).toEqual(["todo"]);
    expect(ids(searchOverlayButtons(buttons, pages, "etude"))).toEqual(["score"]);
    // Only the last part of a path counts, not the folders above it.
    expect(ids(searchOverlayButtons(buttons, pages, "synthetic"))).toEqual([]);
  });

  test("the best match comes first, ties keep the dictionary order", () => {
    const buttons = [
      button("memo", "作曲メモ"),
      button("alias", "Notes", { aliases: ["作曲ノート"] }),
      button("word", "My 作曲"),
      button("start", "作曲ツール"),
      button("exact", "作曲"),
      button("page", "Synth", { overlayPageId: "music" }),
    ];
    const order = ["memo", "alias", "word", "start", "exact", "page"];
    expect(ids(searchOverlayButtons(buttons, pages, "作曲", order))).toEqual([
      "exact",
      "memo",
      "start",
      "word",
      "alias",
      "page",
    ]);
  });

  test("an empty query keeps every dictionary item in the dictionary order", () => {
    const buttons = [button("b", "B"), button("a", "A"), button("hidden", "C", { showInOverlay: false })];
    expect(ids(searchOverlayButtons(buttons, pages, "  ", ["a", "b"]))).toEqual(["a", "b"]);
  });
});
