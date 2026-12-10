import { afterEach, describe, expect, test, vi } from "vitest";
import {
  EXPANDED_FOLDERS_KEY,
  INSTRUCTION_ORDER_KEY,
  fileStem,
  instructionExtension,
  instructionFileIcon,
  instructionFileTone,
  isEditableInstruction,
  isClipCollectionName,
  isHtmlLikeInstruction,
  isMhtmlInstruction,
  isWithinPath,
  matchingRoot,
  orderEntries,
  parentPath,
  pathKey,
  readExpandedFolders,
  readInstructionOrder,
  replacePathPrefix,
  resultBreadcrumb,
  rewriteProjectReferences,
  writeExpandedFolders,
} from "../../src/components/instructions/instructionTreeUtils";
import type { InstructionEntry, InstructionRoot, LauncherProject } from "../../src/types";
import { createPublicFixture } from "../e2e/support/fixtures";

// V170 S2: these pin down how the instruction tree's pure helpers behave today, so moving them out
// of InstructionTree.tsx (and later changes) can be checked against the same answers.

const root = (path: string, name: string): InstructionRoot => ({ path, name, available: true });
const entry = (path: string, name: string): InstructionEntry => ({
  path,
  name,
  kind: "file",
  readOnly: false,
});

describe("paths", () => {
  test("pathKey uses backslashes, drops trailing separators and ignores case", () => {
    expect(pathKey("C:/Docs/Notes/")).toBe("c:\\docs\\notes");
    expect(pathKey("C:\\Docs\\\\")).toBe("c:\\docs");
  });

  test("isWithinPath accepts the root itself and its children, not a sibling with the same prefix", () => {
    expect(isWithinPath("C:\\Docs", "c:/docs/")).toBe(true);
    expect(isWithinPath("C:\\Docs\\a.md", "C:\\Docs")).toBe(true);
    expect(isWithinPath("C:\\Docs2\\a.md", "C:\\Docs")).toBe(false);
  });

  test("parentPath stops at the drive", () => {
    expect(parentPath("C:/Docs/sub/a.md")).toBe("C:\\Docs\\sub");
    expect(parentPath("C:\\Docs\\")).toBe(null);
  });

  test("replacePathPrefix only rewrites paths under the old path", () => {
    expect(replacePathPrefix("C:\\Docs\\old\\a.md", "C:\\Docs\\old", "C:\\Docs\\new")).toBe(
      "C:\\Docs\\new\\a.md",
    );
    expect(replacePathPrefix("C:\\Docs\\older\\a.md", "C:\\Docs\\old", "C:\\Docs\\new")).toBe(null);
  });

  test("matchingRoot picks the longest root that holds the path", () => {
    const roots = [root("C:\\Docs", "Docs"), root("C:\\Docs\\Deep", "Deep")];
    expect(matchingRoot("C:\\Docs\\Deep\\a.md", roots)?.name).toBe("Deep");
    expect(matchingRoot("E:\\Other\\a.md", roots)).toBe(null);
  });

  test("resultBreadcrumb names the root and the folders between it and the file", () => {
    const roots = [root("C:\\Docs", "手順")];
    expect(resultBreadcrumb(entry("C:\\Docs\\a.md", "a.md"), roots)).toBe("手順");
    expect(resultBreadcrumb(entry("C:\\Docs\\one\\two\\a.md", "a.md"), roots)).toBe(
      "手順 / one / two",
    );
    expect(resultBreadcrumb(entry("E:\\x\\a.md", "a.md"), roots)).toBe("");
  });
});

describe("file names", () => {
  test("fileStem drops the last extension but keeps a leading dot", () => {
    expect(fileStem("plan.v2.md")).toBe("plan.v2");
    expect(fileStem(".hidden")).toBe(".hidden");
  });

  test("kinds, icons, tones and extensions follow the file name", () => {
    const cases: Array<[string, string, string, string]> = [
      ["Reading.CLIPS", "clips", "clips", "clips"],
      ["book.ZIP", "fileImages", "images", "zip"],
      ["page.mhtml", "fileWeb", "mhtml", "mhtml"],
      ["page.mht", "fileWeb", "mhtml", "mht"],
      ["page.html", "fileCode", "html", "html"],
      ["note.TXT", "fileText", "text", "txt"],
      ["note.md", "book", "markdown", "md"],
      ["no-extension", "book", "markdown", "md"],
    ];
    for (const [name, icon, tone, extension] of cases) {
      expect([
        instructionFileIcon(name),
        instructionFileTone(name),
        instructionExtension(name),
      ]).toEqual([icon, tone, extension]);
    }
    expect(isMhtmlInstruction("a.MHT")).toBe(true);
    expect(isHtmlLikeInstruction("a.mhtml")).toBe(true);
    expect(isHtmlLikeInstruction("a.md")).toBe(false);
    expect(isEditableInstruction("a.MD")).toBe(true);
    expect(isEditableInstruction("a.txt")).toBe(true);
    expect(isEditableInstruction("a.html")).toBe(false);
    expect(isEditableInstruction("a.clips")).toBe(false);
  });

  test("v1.8.0 C1 a clip collection is a name that ends with .clips after at least one character", () => {
    expect(isClipCollectionName("Reading.clips")).toBe(true);
    expect(isClipCollectionName("C:\\Docs\\Reading.Clips")).toBe(true);
    expect(isClipCollectionName("C:\\Docs\\Reading.clips\\")).toBe(true);
    expect(isClipCollectionName(".clips")).toBe(false);
    expect(isClipCollectionName("C:\\Docs\\.clips")).toBe(false);
    expect(isClipCollectionName("Reading.clips.md")).toBe(false);
    expect(isClipCollectionName("clips")).toBe(false);
  });
});

describe("order", () => {
  test("orderEntries puts saved paths first in their saved order and keeps the rest as they were", () => {
    const items = ["C:\\D\\a", "C:\\D\\b", "C:\\D\\c", "C:\\D\\d"].map((path) => ({ path }));
    expect(orderEntries(items, ["c:/d/c", "C:\\D\\a"]).map((item) => item.path)).toEqual([
      "C:\\D\\c",
      "C:\\D\\a",
      "C:\\D\\b",
      "C:\\D\\d",
    ]);
  });
});

describe("localStorage", () => {
  const store = new Map<string, string>();
  const stubStorage = () =>
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    });

  afterEach(() => {
    store.clear();
    vi.unstubAllGlobals();
  });

  test("the expanded folders are saved as a list and read back keyed by pathKey", () => {
    stubStorage();
    writeExpandedFolders({ "c:\\docs": "C:\\Docs", "c:\\docs\\sub": "C:\\Docs\\Sub" });
    expect(JSON.parse(store.get(EXPANDED_FOLDERS_KEY) ?? "")).toEqual([
      "C:\\Docs",
      "C:\\Docs\\Sub",
    ]);
    expect(readExpandedFolders()).toEqual({
      "c:\\docs": "C:\\Docs",
      "c:\\docs\\sub": "C:\\Docs\\Sub",
    });
  });

  test("broken or wrong-shaped saved values read as empty, and non-strings are skipped", () => {
    stubStorage();
    store.set(EXPANDED_FOLDERS_KEY, "{not json");
    expect(readExpandedFolders()).toEqual({});
    store.set(EXPANDED_FOLDERS_KEY, JSON.stringify(["C:\\A", 3, "  "]));
    expect(readExpandedFolders()).toEqual({ "c:\\a": "C:\\A" });
    store.set(INSTRUCTION_ORDER_KEY, JSON.stringify(["not", "an", "object"]));
    expect(readInstructionOrder()).toEqual({});
    store.set(INSTRUCTION_ORDER_KEY, JSON.stringify({ "c:\\d": ["C:\\D\\a", 1], other: "x" }));
    expect(readInstructionOrder()).toEqual({ "c:\\d": ["C:\\D\\a"] });
  });
});

describe("rewriteProjectReferences", () => {
  const withInstruction = (path: string | undefined): LauncherProject => {
    const base = createPublicFixture().config.projects[0];
    if (!base?.nextStep) throw new Error("the fixture needs a project with a next step");
    return {
      ...base,
      id: `p-${path ?? "none"}`,
      name: `project ${path ?? "none"}`,
      nextStep: { ...base.nextStep, instructionPath: path, instructionOpenOnStart: true },
      legacyNextStepSettings: undefined,
    };
  };

  test("moves the paths under a renamed folder and names the projects it changed", () => {
    const config = {
      ...createPublicFixture().config,
      projects: [withInstruction("C:\\Docs\\old\\a.md"), withInstruction("C:\\Docs\\other.md")],
    };
    const result = rewriteProjectReferences(config, "C:\\Docs\\old", "C:\\Docs\\new");
    expect(result.changed).toBe(true);
    expect(result.projectNames).toEqual(["project C:\\Docs\\old\\a.md"]);
    expect(result.config.projects.map((project) => project.nextStep?.instructionPath)).toEqual([
      "C:\\Docs\\new\\a.md",
      "C:\\Docs\\other.md",
    ]);
  });

  test("a removed path drops the instruction and its open-on-start flag", () => {
    const config = {
      ...createPublicFixture().config,
      projects: [withInstruction("C:\\Docs\\a.md")],
    };
    const result = rewriteProjectReferences(config, "C:\\Docs\\a.md", null);
    expect(result.config.projects[0]?.nextStep?.instructionPath).toBeUndefined();
    expect(result.config.projects[0]?.nextStep?.instructionOpenOnStart).toBeUndefined();
  });

  test("nothing under the path leaves the config as it was", () => {
    const config = { ...createPublicFixture().config, projects: [withInstruction(undefined)] };
    const result = rewriteProjectReferences(config, "C:\\Docs", "C:\\New");
    expect(result.changed).toBe(false);
    expect(result.projectNames).toEqual([]);
  });
});
