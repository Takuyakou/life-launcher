import { describe, expect, test } from "vitest";
import { overlayPageAfterGroupChange, overlayPageIdForGroup } from "../../src/overlayPages";

// v1.8.0 D2: a sidebar group and the dictionary page of the same name.

const pages = [
  { id: "tools", name: "ツール" },
  { id: "material", name: " 資料 " },
  { id: "docs", name: "Docs" },
];

describe("overlayPageIdForGroup", () => {
  test("finds the page of the same name (case and outer spaces do not matter)", () => {
    expect(overlayPageIdForGroup(pages, "資料")).toBe("material");
    expect(overlayPageIdForGroup(pages, "docs ")).toBe("docs");
    expect(overlayPageIdForGroup(pages, "リンク")).toBeNull();
    expect(overlayPageIdForGroup(pages, "")).toBeNull();
    expect(overlayPageIdForGroup(undefined, "資料")).toBeNull();
  });
});

describe("overlayPageAfterGroupChange", () => {
  test("follows the group from 未分類 or from the old group's page", () => {
    expect(overlayPageAfterGroupChange(pages, "リンク", "資料", null, false)).toBe("material");
    expect(overlayPageAfterGroupChange(pages, "資料", "リンク", "material", false)).toBeNull();
    expect(overlayPageAfterGroupChange(pages, "資料", "ツール", "material", false)).toBe("tools");
  });

  test("keeps a page picked by hand or for another reason", () => {
    expect(overlayPageAfterGroupChange(pages, "資料", "ツール", "material", true)).toBe("material");
    expect(overlayPageAfterGroupChange(pages, "資料", "ツール", "docs", false)).toBe("docs");
  });
});
