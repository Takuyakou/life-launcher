import { describe, expect, test } from "vitest";
import { copiedPageName } from "../../src/components/dictionary/dictionaryItemModel";

// v1.8.0 D1: the name of a copied dictionary page.

describe("copiedPageName", () => {
  test("adds (1), or the next free number", () => {
    expect(copiedPageName("ツール", [{ name: "ツール" }], 24)).toBe("ツール(1)");
    expect(
      copiedPageName("ツール", [{ name: "ツール" }, { name: "ツール(1)" }, { name: "ツール(2)" }], 24),
    ).toBe("ツール(3)");
    expect(copiedPageName("Docs", [{ name: "docs(1)" }], 24)).toBe("Docs(2)");
  });

  test("shortens a long name so the whole stays within the limit", () => {
    const name = "あ".repeat(24);
    const copied = copiedPageName(name, [{ name }], 24);
    expect([...copied]).toHaveLength(24);
    expect(copied.endsWith("(1)")).toBe(true);
  });
});
