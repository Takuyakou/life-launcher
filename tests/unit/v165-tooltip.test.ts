import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { placeTooltip, tip } from "../../src/tooltip/tooltip";

// v1.6.5 PR 3.6: the app's own tooltip. tip() writes the attributes, placeTooltip() decides where
// it goes, and no element may go back to the Windows tooltip (`title`).

describe("tip()", () => {
  test("text, key, cut-off-only and hidden-label-only", () => {
    expect(tip("閉じる")).toEqual({ "data-tooltip": "閉じる" });
    expect(tip(null, { key: "F2" })).toEqual({ "data-tooltip-key": "F2" });
    expect(tip("検索", { key: "Ctrl+F" })).toEqual({
      "data-tooltip": "検索",
      "data-tooltip-key": "Ctrl+F",
    });
    expect(tip("長い文", { overflow: true })).toEqual({
      "data-tooltip": "長い文",
      "data-tooltip-overflow": "",
    });
    expect(tip("設定を開く", { whenHidden: ".viewToggleButtonLabel" })).toEqual({
      "data-tooltip": "設定を開く",
      "data-tooltip-when-hidden": ".viewToggleButtonLabel",
    });
  });

  test("nothing to say gives no attributes at all", () => {
    expect(tip(undefined)).toEqual({});
    expect(tip(null)).toEqual({});
    expect(tip("   ")).toEqual({});
    expect(tip("", { overflow: true })).toEqual({});
    expect(tip(null, { key: " " })).toEqual({});
  });
});

describe("placeTooltip()", () => {
  const viewport = { width: 1000, height: 600 };
  const size = { width: 100, height: 28 };

  test("centred 7px below the element", () => {
    expect(placeTooltip({ left: 450, top: 100, right: 550, bottom: 130 }, size, viewport)).toEqual({
      left: 450,
      top: 137,
      placement: "below",
    });
  });

  test("above when below does not fit", () => {
    expect(placeTooltip({ left: 450, top: 560, right: 550, bottom: 590 }, size, viewport)).toEqual({
      left: 450,
      top: 525,
      placement: "above",
    });
  });

  test("kept 8px inside the left and right edges", () => {
    expect(placeTooltip({ left: 0, top: 100, right: 20, bottom: 130 }, size, viewport).left).toBe(
      8,
    );
    expect(
      placeTooltip({ left: 980, top: 100, right: 1000, bottom: 130 }, size, viewport).left,
    ).toBe(892);
  });

  test("in a window too short for either side, on the roomier side and inside the window", () => {
    const tiny = { width: 340, height: 60 };
    const result = placeTooltip({ left: 100, top: 10, right: 130, bottom: 40 }, size, tiny);
    expect(result.placement).toBe("below");
    expect(result.top).toBeGreaterThanOrEqual(8);
    expect(result.top + size.height).toBeLessThanOrEqual(60 - 8);
  });
});

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

test("no element uses `title` for a tooltip (only dialog headings and the HTML preview frame)", () => {
  // ConfirmDialog's `title` is its heading; an iframe's `title` is its accessible name.
  const allowed = new Set(["ConfirmDialog", "iframe"]);
  const found: string[] = [];
  for (const file of tsxFiles("src")) {
    const source = readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(sourceFile) === "title") {
        const tag = (node.parent.parent as ts.JsxOpeningLikeElement).tagName.getText(sourceFile);
        if (!allowed.has(tag)) {
          const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
          found.push(`${file}:${line} <${tag}>`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  expect(found, "use tip() from src/tooltip/tooltip.ts instead of title").toEqual([]);
});
