import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, test } from "vitest";

// V170 S0-2: the render-count comparison is a plain ESM script, loaded by URL and typed here.

type Counts = Record<string, Record<string, number>>;
type Row = {
  operation: string;
  component: string;
  base: number | null;
  head: number | null;
  status: "more" | "fewer" | "same" | "no-base" | "no-head";
};
type Result = { rows: Row[]; increased: number };
type Engine = {
  compareRenderReports: (base: Counts, head: Counts) => Result;
  formatRenderComparison: (result: Result) => string;
};

const engineUrl = pathToFileURL(join(process.cwd(), "scripts", "render-report-diff.mjs")).href;
let engine: Engine;

beforeAll(async () => {
  engine = (await import(engineUrl)) as Engine;
});

const row = (result: Result, component: string) =>
  result.rows.find((entry) => entry.component === component);

describe("compareRenderReports", () => {
  test("a component that renders more on the head side is counted and fails the comparison", () => {
    const result = engine.compareRenderReports(
      { typing: { TopBar: 10 } },
      { typing: { TopBar: 11 } },
    );
    expect(row(result, "TopBar")).toEqual({
      operation: "typing",
      component: "TopBar",
      base: 10,
      head: 11,
      status: "more",
    });
    expect(result.increased).toBe(1);
    expect(engine.formatRenderComparison(result)).toContain("<- more");
  });

  test("a component that renders less is shown but does not fail", () => {
    const result = engine.compareRenderReports(
      { typing: { TopBar: 10 } },
      { typing: { TopBar: 0 } },
    );
    expect(row(result, "TopBar")?.status).toBe("fewer");
    expect(result.increased).toBe(0);
  });

  test("the same count is same and does not fail", () => {
    const result = engine.compareRenderReports(
      { typing: { TopBar: 3, DoNowBand: 0 } },
      { typing: { TopBar: 3, DoNowBand: 0 } },
    );
    expect(result.rows.map((entry) => entry.status)).toEqual(["same", "same"]);
    expect(result.increased).toBe(0);
  });

  test("a component with no count on the base side is shown as - and not compared", () => {
    const result = engine.compareRenderReports(
      { typing: { DashboardApp: 1 } },
      { typing: { DashboardApp: 1, TopBar: 25 } },
    );
    expect(row(result, "TopBar")).toMatchObject({ base: null, head: 25, status: "no-base" });
    expect(result.increased).toBe(0);
    expect(engine.formatRenderComparison(result)).toMatch(/TopBar\s+- -> 25/);
  });
});
