import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

// V170 S0-1: the diff engine is a plain ESM script (no declaration file), so it is loaded by URL
// and typed here. The CLI is exercised by npm run style:compare; these tests cover the pure logic.

type SnapshotElement = { key: string; styles: Record<string, string | number> };
type Snapshot = {
  sceneId: string;
  viewport: { width: number; height: number };
  elementCount: number;
  elements: SnapshotElement[];
};
type Diff = {
  type: "missing-scene" | "extra-scene" | "missing-element" | "extra-element" | "style-diff";
  sceneId: string;
  elementKey?: string;
  property?: string;
  base?: string | number | null;
  head?: string | number | null;
};
type Result = { diffs: Diff[]; totalDiffs: number; byScene: Record<string, number> };
type Engine = {
  compareSnapshotObjects: (base: Snapshot, head: Snapshot) => Result;
  compareSnapshotDirs: (baseDir: string, headDir: string, options?: { limit?: number }) => Result;
  formatDiffReport: (result: Result, options?: { limit?: number }) => string;
  DEFAULT_DIFF_LIMIT: number;
};

const engineUrl = pathToFileURL(join(process.cwd(), "scripts", "style-snapshot-diff.mjs")).href;
let engine: Engine;

beforeAll(async () => {
  engine = (await import(engineUrl)) as Engine;
});

function scene(sceneId: string, elements: SnapshotElement[]): Snapshot {
  return {
    sceneId,
    viewport: { width: 800, height: 600 },
    elementCount: elements.length,
    elements,
  };
}

function element(key: string, styles: Record<string, string | number>): SnapshotElement {
  return { key, styles };
}

let tempRoot: string;
let directorySeed = 0;

function makeDir(prefix: string): string {
  directorySeed += 1;
  const directory = join(tempRoot, `${prefix}-${directorySeed}`);
  mkdirSync(directory, { recursive: true });
  return directory;
}

function writeScene(directory: string, snapshot: Snapshot) {
  writeFileSync(join(directory, `${snapshot.sceneId}.json`), JSON.stringify(snapshot), "utf8");
}

beforeAll(() => {
  tempRoot = mkdtempSync(join(tmpdir(), "style-snapshot-diff-test-"));
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3 });
});

describe("compareSnapshotObjects", () => {
  test("identical snapshots have no differences", () => {
    const base = scene("main", [
      element("body>div[1]", { color: "rgb(1, 2, 3)", "rect.width": 10 }),
    ]);
    const result = engine.compareSnapshotObjects(base, structuredClone(base));
    expect(result.totalDiffs).toBe(0);
    expect(result.diffs).toEqual([]);
    expect(result.byScene).toEqual({});
  });

  test("one changed style property is reported with scene, element, property and both values", () => {
    const base = scene("main", [
      element("body>div[1]", { color: "rgb(1, 2, 3)", "rect.width": 10 }),
    ]);
    const head = scene("main", [
      element("body>div[1]", { color: "rgb(4, 5, 6)", "rect.width": 10 }),
    ]);
    const result = engine.compareSnapshotObjects(base, head);
    expect(result.totalDiffs).toBe(1);
    expect(result.diffs[0]).toEqual({
      type: "style-diff",
      sceneId: "main",
      elementKey: "body>div[1]",
      property: "color",
      base: "rgb(1, 2, 3)",
      head: "rgb(4, 5, 6)",
    });
    expect(result.byScene).toEqual({ main: 1 });

    const width = engine.compareSnapshotObjects(
      scene("main", [element("body>div[1]", { "rect.width": 10 })]),
      scene("main", [element("body>div[1]", { "rect.width": 10.5 })]),
    );
    expect(width.diffs[0]).toMatchObject({
      type: "style-diff",
      property: "rect.width",
      base: 10,
      head: 10.5,
    });
  });

  test("a changed pseudo-element property is detected", () => {
    const base = scene("main", [
      element("body>button[1]::before", { content: '"+"', color: "rgb(1, 1, 1)" }),
    ]);
    const head = scene("main", [
      element("body>button[1]::before", { content: '"+"', color: "rgb(2, 2, 2)" }),
    ]);
    const result = engine.compareSnapshotObjects(base, head);
    expect(result.diffs).toHaveLength(1);
    expect(result.diffs[0]).toMatchObject({
      type: "style-diff",
      elementKey: "body>button[1]::before",
      property: "color",
      base: "rgb(1, 1, 1)",
      head: "rgb(2, 2, 2)",
    });
  });

  test("added and removed elements are reported by key", () => {
    const base = scene("main", [
      element("body>div[1]", { color: "rgb(0, 0, 0)" }),
      element("body>div[2]", { color: "rgb(0, 0, 0)" }),
    ]);
    const head = scene("main", [
      element("body>div[1]", { color: "rgb(0, 0, 0)" }),
      element("body>div[2].extra[1]", { color: "rgb(0, 0, 0)" }),
    ]);
    const result = engine.compareSnapshotObjects(base, head);
    expect(result.totalDiffs).toBe(2);
    expect(result.diffs).toContainEqual({
      type: "missing-element",
      sceneId: "main",
      elementKey: "body>div[2]",
    });
    expect(result.diffs).toContainEqual({
      type: "extra-element",
      sceneId: "main",
      elementKey: "body>div[2].extra[1]",
    });
  });
});

describe("compareSnapshotDirs", () => {
  test("added and removed scenes are reported", () => {
    const baseDir = makeDir("scenes-base");
    const headDir = makeDir("scenes-head");
    writeScene(baseDir, scene("only-base", [element("body[1]", { color: "red" })]));
    writeScene(headDir, scene("only-head", [element("body[1]", { color: "red" })]));
    const result = engine.compareSnapshotDirs(baseDir, headDir);
    expect(result.totalDiffs).toBe(2);
    expect(result.diffs).toContainEqual({ type: "missing-scene", sceneId: "only-base" });
    expect(result.diffs).toContainEqual({ type: "extra-scene", sceneId: "only-head" });
    expect(engine.formatDiffReport(result)).toContain("2 difference(s)");
  });

  test("the display limit keeps the real total and caps the shown details at 200", () => {
    const baseDir = makeDir("many-base");
    const headDir = makeDir("many-head");
    const properties = Array.from({ length: 250 }, (_, index) => `property-${index}`);
    writeScene(
      baseDir,
      scene(
        "many",
        properties.map((property) =>
          element(`body>div[${properties.indexOf(property)}][1]`, { [property]: "a" }),
        ),
      ),
    );
    writeScene(
      headDir,
      scene(
        "many",
        properties.map((property) =>
          element(`body>div[${properties.indexOf(property)}][1]`, { [property]: "b" }),
        ),
      ),
    );
    const result = engine.compareSnapshotDirs(baseDir, headDir);
    expect(result.totalDiffs).toBe(250);
    const report = engine.formatDiffReport(result);
    const detailLines = report.split("\n").filter((line) => line.trim().startsWith("style-diff"));
    expect(detailLines).toHaveLength(engine.DEFAULT_DIFF_LIMIT);
    expect(engine.DEFAULT_DIFF_LIMIT).toBe(200);
    expect(report).toContain("250 difference(s)");
    expect(report).toContain("... 50 more difference(s)");
    expect(report).toContain("many: 250");
  });

  test("identical directories report no differences", () => {
    const baseDir = makeDir("same-base");
    const headDir = makeDir("same-head");
    const snapshot = scene("same", [element("body[1]", { color: "red" })]);
    writeScene(baseDir, snapshot);
    writeScene(headDir, snapshot);
    const result = engine.compareSnapshotDirs(baseDir, headDir);
    expect(result.totalDiffs).toBe(0);
    expect(engine.formatDiffReport(result)).toContain("0 difference(s)");
  });
});
