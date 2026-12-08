import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, test } from "vitest";

// V170 S0-3: the CSS audit is a plain ESM script, loaded by URL and typed here.

type Sheet = { file: string; text: string };
type Summary = {
  rules: number;
  selectors: number;
  crossFileSelectors: number;
  inFileDuplicates: number;
  important: number;
  unusedClassCandidates: number;
  variables: number;
  duplicateVariableDefinitions: number;
  unusedVariables: number;
};
type Audit = {
  summary: Summary;
  crossFile: { selector: string; context: string; places: string[] }[];
  inFile: { file: string; selector: string; places: string[] }[];
  important: { place: string; property: string }[];
  unusedClasses: { name: string }[];
  unusedVariables: { name: string }[];
};
type Hazards = {
  specificity: string;
  counts: { before: number; after: number; removed: number };
  groups: { definitions: string[]; hazards: { place: string; property: string }[] }[];
};
type Engine = {
  auditCss: (sheets: Sheet[], sources?: string[]) => Audit;
  findHazards: (
    audit: Audit,
    selector: string,
    options?: { to?: string; classSets?: Set<string>[] },
  ) => Hazards;
  specificity: (selector: string) => number[];
};

const engineUrl = pathToFileURL(join(process.cwd(), "scripts", "css-audit.mjs")).href;
let engine: Engine;

beforeAll(async () => {
  engine = (await import(engineUrl)) as Engine;
});

const A = `/* .commented { color: red } */
.a { color: red; }
.a > .b, .c { margin: 0 !important; --gap: 4px; }
@media (max-width: 600px) {
  .a { color: blue; }
}
@keyframes spin { from { opacity: 0; } to { opacity: 1; } }
.a { padding: 1px; }
.built-one { content: "{ .notAClass }"; }
`;
const B = `.a{color:green}
.a  >  .b { margin: 1px; }
.lonely { color: var(--gap); --unused: 1px; }
@media (max-width: 600px) { .c { color: red; } }
`;
const sheets = [
  { file: "one.css", text: A },
  { file: "two.css", text: B },
];
const sources = ['className="a b c"', "const name = `built-${kind}`;"];

describe("auditCss", () => {
  test("counts rules, selectors and !important, and leaves @keyframes and comments out", () => {
    const { summary, important } = engine.auditCss(sheets, sources);
    expect(summary.rules).toBe(9);
    expect(summary.selectors).toBe(10);
    expect(summary.important).toBe(1);
    expect(important[0]).toMatchObject({ place: "one.css:3", property: "margin" });
  });

  test("finds the same selector in two files only within the same context", () => {
    const { crossFile } = engine.auditCss(sheets, sources);
    expect(crossFile.map((entry) => entry.selector).sort()).toEqual([".a", ".a > .b"]);
    expect(crossFile.find((entry) => entry.selector === ".a")?.places).toEqual([
      "one.css:2",
      "one.css:8",
      "two.css:1",
    ]);
  });

  test("finds a selector written twice in one file (the @media one is apart)", () => {
    const { inFile } = engine.auditCss(sheets, sources);
    expect(inFile).toEqual([
      { file: "one.css", selector: ".a", context: "", places: ["one.css:2", "one.css:8"] },
    ]);
  });

  test("lists classes no source names, except names built from a template prefix", () => {
    const { unusedClasses } = engine.auditCss(sheets, sources);
    expect(unusedClasses.map((entry) => entry.name)).toEqual(["lonely"]);
  });

  test("lists variables nobody var()-s and variables defined twice for one selector", () => {
    const twice = engine.auditCss([
      { file: "x.css", text: ":root { --x: 1; }\n:root { --x: 2; }" },
    ]);
    expect(twice.summary.duplicateVariableDefinitions).toBe(1);
    const { summary, unusedVariables } = engine.auditCss(sheets, sources);
    expect(summary.variables).toBe(2);
    expect(unusedVariables.map((entry) => entry.name)).toEqual(["--unused"]);
  });
});

describe("specificity", () => {
  test.each([
    [".a", "0,1,0"],
    [".a .b", "0,2,0"],
    [".a:hover", "0,2,0"],
    [":where(.a) .b", "0,1,0"],
    [".a:is(.b, #c)", "1,1,0"],
    ["div.a::before", "0,1,2"],
    [".a:not(.b .c)", "0,3,0"],
    ["a:before", "0,0,2"],
  ])("%s weighs %s", (selector, weight) => {
    expect(engine.specificity(selector).join(",")).toBe(weight);
  });
});

describe("findHazards", () => {
  const css = `.x { color: red; }
.y { color: blue; }
.y .z { color: blue; }
.w { color: blue !important; }
.v { margin: 0; }
.x { color: green; }
.u { color: black; }
`;
  test("lists only rules between the places with the same property, weight and !important", () => {
    const audit = engine.auditCss([{ file: "h.css", text: css }]);
    const result = engine.findHazards(audit, ".x");
    expect(result.specificity).toBe("0,1,0");
    expect(result.groups[0].definitions).toEqual(["h.css:1", "h.css:6"]);
    expect(result.groups[0].hazards.map((hazard) => hazard.place)).toEqual(["h.css:2"]);
  });

  test("with --to, looks up to the end of that file", () => {
    const audit = engine.auditCss([
      { file: "h.css", text: css },
      { file: "later.css", text: ".t { color: red; }\n" },
    ]);
    const result = engine.findHazards(audit, ".x", { to: "later.css" });
    expect(result.groups[0].hazards.map((hazard) => hazard.place)).toEqual([
      "h.css:2",
      "h.css:7",
      "later.css:1",
    ]);
  });
});

describe("findHazards: shorthand groups and real class pairs", () => {
  const places = (css: string, selector: string, classSets?: Set<string>[]) => {
    const audit = engine.auditCss([{ file: "s.css", text: css }]);
    const result = engine.findHazards(audit, selector, classSets ? { classSets } : {});
    return { result, places: result.groups[0]?.hazards.map((hazard) => hazard.place) ?? [] };
  };
  const moving = (between: string) => `.a { margin-top: 1px; }\n${between}\n.a { color: red; }\n`;

  test("a shorthand and its longhand are the same property", () => {
    expect(places(moving(".b { margin: 0; }"), ".a").places).toEqual(["s.css:2"]);
  });

  test("different groups do not meet (margin and padding)", () => {
    expect(places(moving(".b { padding: 0; }"), ".a").places).toEqual([]);
  });

  test("with snapshot classes, a pair that no element carries is removed and counted", () => {
    const css = moving(".b { margin: 0; }");
    const apart = places(css, ".a", [new Set(["a"]), new Set(["b"])]);
    expect(apart.places).toEqual([]);
    expect(apart.result.counts).toEqual({ before: 1, after: 0, removed: 1 });
    expect(places(css, ".a", [new Set(["a", "b", "c"])]).places).toEqual(["s.css:2"]);
  });

  test("a selector without a class in its rightmost part is kept (cannot be checked)", () => {
    const css = `p { margin-top: 1px; }\ndiv { margin: 0; }\np { color: red; }\n`;
    expect(places(css, "p", [new Set(["a"])]).places).toEqual(["s.css:2"]);
  });

  test("a different pseudo-element does not meet", () => {
    const css = (other: string) =>
      `.a::before { margin-top: 1px; }\n${other} { margin: 0; }\n.a::before { color: red; }\n`;
    const both = [new Set(["a", "b"])];
    expect(places(css(".b::after"), ".a::before", both).places).toEqual([]);
    expect(places(css(".b::before"), ".a::before", both).places).toEqual(["s.css:2"]);
  });
});
