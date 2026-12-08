// V170 S0-2: compare two sets of render counts collected by tests/e2e/manual/render-report.spec.ts.
//
// One operation is one JSON file: { operation, counts: { <component>: <renders> } }. A component
// appears in `counts` only when it has a probeRender() call, so a component that is missing on the
// base side has no probe there yet: it is shown as "-" and not compared.
//
// Pure functions (importable from the Vitest suite) + a CLI:
//   node scripts/render-report-diff.mjs <baseDir> <headDir>     compare; exit 1 when head renders more
//   node scripts/render-report-diff.mjs <dir>                   print one table, no comparison

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Read every `<operation>.json` in a directory into { [operation]: counts }. */
export function readRenderReportDir(directory) {
  const reports = {};
  for (const name of readdirSync(directory).sort()) {
    if (!name.endsWith(".json")) continue;
    const report = JSON.parse(readFileSync(join(directory, name), "utf8"));
    reports[report.operation ?? name.replace(/\.json$/, "")] = report.counts ?? {};
  }
  return reports;
}

/**
 * Compare base and head ({ [operation]: { [component]: count } }). Every operation × component
 * becomes a row: "more" when head renders more than base, "fewer", "same", "no-base" when the
 * component has no count on the base side, "no-head" when it has none on the head side.
 * `increased` is the number of "more" rows; the comparison fails when it is above 0.
 */
export function compareRenderReports(base, head) {
  const rows = [];
  const operations = Array.from(new Set([...Object.keys(base), ...Object.keys(head)])).sort();
  for (const operation of operations) {
    const baseCounts = base[operation] ?? {};
    const headCounts = head[operation] ?? {};
    const components = Array.from(
      new Set([...Object.keys(baseCounts), ...Object.keys(headCounts)]),
    ).sort();
    for (const component of components) {
      const baseValue = component in baseCounts ? baseCounts[component] : null;
      const headValue = component in headCounts ? headCounts[component] : null;
      let status;
      if (baseValue === null) status = "no-base";
      else if (headValue === null) status = "no-head";
      else if (headValue > baseValue) status = "more";
      else if (headValue < baseValue) status = "fewer";
      else status = "same";
      rows.push({ operation, component, base: baseValue, head: headValue, status });
    }
  }
  return { rows, increased: rows.filter((row) => row.status === "more").length };
}

function cell(value) {
  return value === null || value === undefined ? "-" : String(value);
}

/** Table of "base -> head" per operation and component, with the rows that grew marked. */
export function formatRenderComparison(result) {
  const lines = ["render comparison (base -> head):"];
  let operation = null;
  for (const row of result.rows) {
    if (row.operation !== operation) {
      operation = row.operation;
      lines.push(`  ${operation}`);
    }
    const mark = row.status === "more" ? "  <- more" : "";
    lines.push(
      `    ${row.component.padEnd(24)} ${cell(row.base).padStart(4)} -> ${cell(row.head)}${mark}`,
    );
  }
  lines.push(`increased: ${result.increased}`);
  return lines.join("\n");
}

/** Table of one side only (render:report). */
export function formatRenderReport(reports) {
  const lines = ["render report:"];
  for (const operation of Object.keys(reports).sort()) {
    lines.push(`  ${operation}`);
    const counts = reports[operation];
    for (const component of Object.keys(counts).sort()) {
      lines.push(`    ${component.padEnd(24)} ${cell(counts[component]).padStart(4)}`);
    }
  }
  return lines.join("\n");
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const [first, second] = process.argv.slice(2);
  try {
    if (!first) {
      console.error("usage: node scripts/render-report-diff.mjs <baseDir> [<headDir>]");
      process.exitCode = 1;
    } else if (!second) {
      console.log(formatRenderReport(readRenderReportDir(first)));
    } else {
      const result = compareRenderReports(readRenderReportDir(first), readRenderReportDir(second));
      console.log(formatRenderComparison(result));
      process.exitCode = result.increased > 0 ? 1 : 0;
    }
  } catch (error) {
    console.error(`[render-report-diff] ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
