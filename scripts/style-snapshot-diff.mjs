// V170 S0-1: compare two sets of computed-style snapshots collected by
// tests/e2e/manual/style-snapshot.spec.ts.
//
// One scene is one JSON file: { sceneId, viewport, elementCount, elements }. Every element (and
// every ::before / ::after that has content) carries a key made of its place in the DOM, so a
// changed tag, class or order shows up as an added / removed element, and every style property
// that differs shows up as a style-diff with its scene, element, property and both values.
//
// Pure functions (importable from the Vitest suite) + a CLI:
//   node scripts/style-snapshot-diff.mjs <baseDir> <headDir> [--limit 200]
// Exit code 0 when the two directories are identical, 1 when anything differs.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const DEFAULT_DIFF_LIMIT = 200;

function sortedKeys(object) {
  return Object.keys(object).sort();
}

/**
 * Compare one scene's two snapshots. Returns every difference, the total, and a per-scene count
 * (one scene), in a deterministic order: missing / extra elements first (sorted by key), then
 * style diffs (sorted by key, then property).
 */
export function compareSnapshotObjects(baseSnapshot, headSnapshot) {
  const sceneId = baseSnapshot?.sceneId ?? headSnapshot?.sceneId ?? "unknown";
  const baseElements = elementMap(baseSnapshot);
  const headElements = elementMap(headSnapshot);
  const diffs = [];

  for (const key of sortedKeys(baseElements)) {
    if (!(key in headElements)) diffs.push({ type: "missing-element", sceneId, elementKey: key });
  }
  for (const key of sortedKeys(headElements)) {
    if (!(key in baseElements)) diffs.push({ type: "extra-element", sceneId, elementKey: key });
  }
  for (const key of sortedKeys(baseElements)) {
    const baseElement = baseElements[key];
    const headElement = headElements[key];
    if (!headElement) continue;
    const properties = new Set([
      ...sortedKeys(baseElement.styles ?? {}),
      ...sortedKeys(headElement.styles ?? {}),
    ]);
    for (const property of Array.from(properties).sort()) {
      const base = baseElement.styles?.[property];
      const head = headElement.styles?.[property];
      if (base === head) continue;
      diffs.push({
        type: "style-diff",
        sceneId,
        elementKey: key,
        property,
        base: base ?? null,
        head: head ?? null,
      });
    }
  }
  return { diffs, totalDiffs: diffs.length, byScene: countByScene(diffs) };
}

function elementMap(snapshot) {
  const map = {};
  for (const element of snapshot?.elements ?? []) {
    if (element && typeof element.key === "string") map[element.key] = element;
  }
  return map;
}

function countByScene(diffs) {
  const byScene = {};
  for (const diff of diffs) byScene[diff.sceneId] = (byScene[diff.sceneId] ?? 0) + 1;
  return byScene;
}

/** Read every `<sceneId>.json` in a directory into a Map keyed by sceneId. */
export function readSnapshotDir(directory) {
  const snapshots = new Map();
  for (const name of readdirSync(directory).sort()) {
    if (!name.endsWith(".json")) continue;
    const snapshot = JSON.parse(readFileSync(join(directory, name), "utf8"));
    snapshots.set(snapshot.sceneId ?? name.replace(/\.json$/, ""), snapshot);
  }
  return snapshots;
}

/**
 * Compare two directories of snapshots. Detects missing / extra scenes, then every difference
 * inside the scenes both sides share. `limit` caps the stored detail list; the total is always
 * the real number of differences (formatDiffReport applies its own display limit too).
 */
export function compareSnapshotDirs(baseDir, headDir, { limit = DEFAULT_DIFF_LIMIT } = {}) {
  const base = readSnapshotDir(baseDir);
  const head = readSnapshotDir(headDir);
  const diffs = [];

  for (const sceneId of Array.from(base.keys()).sort()) {
    if (!head.has(sceneId)) diffs.push({ type: "missing-scene", sceneId });
  }
  for (const sceneId of Array.from(head.keys()).sort()) {
    if (!base.has(sceneId)) diffs.push({ type: "extra-scene", sceneId });
  }
  for (const sceneId of Array.from(base.keys()).sort()) {
    if (!head.has(sceneId)) continue;
    diffs.push(...compareSnapshotObjects(base.get(sceneId), head.get(sceneId)).diffs);
  }

  const totalDiffs = diffs.length;
  return {
    diffs: limit > 0 ? diffs.slice(0, limit) : diffs,
    totalDiffs,
    byScene: countByScene(diffs),
  };
}

function describeDiff(diff) {
  switch (diff.type) {
    case "style-diff":
      return `${diff.type} ${diff.sceneId} / ${diff.elementKey} :: ${diff.property}  ${JSON.stringify(diff.base)} -> ${JSON.stringify(diff.head)}`;
    case "missing-element":
    case "extra-element":
      return `${diff.type} ${diff.sceneId} / ${diff.elementKey}`;
    case "missing-scene":
    case "extra-scene":
      return `${diff.type} ${diff.sceneId}`;
    default:
      return `${diff.type} ${diff.sceneId}`;
  }
}

/**
 * Human-readable report: the first `limit` differences, the real total, and a per-scene summary.
 * Deterministic (scenes are sorted, and so are the differences within a scene).
 */
export function formatDiffReport(result, { limit = DEFAULT_DIFF_LIMIT } = {}) {
  const lines = [];
  const total = result?.totalDiffs ?? 0;
  lines.push(`style snapshot comparison: ${total} difference(s)`);
  if (total > 0) {
    const shown = (result.diffs ?? []).slice(0, Math.max(0, limit));
    for (const diff of shown) lines.push(`  ${describeDiff(diff)}`);
    if (total > shown.length) lines.push(`  ... ${total - shown.length} more difference(s)`);
    const byScene = result.byScene ?? {};
    const scenes = Object.keys(byScene).sort((a, b) => byScene[b] - byScene[a] || (a < b ? -1 : 1));
    lines.push("per scene:");
    for (const sceneId of scenes) lines.push(`  ${sceneId}: ${byScene[sceneId]}`);
  }
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = { baseDir: null, headDir: null, limit: DEFAULT_DIFF_LIMIT };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--limit") {
      args.limit = Number(argv[index + 1]);
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      return { help: true, ...args };
    } else if (arg.startsWith("--")) {
      throw new Error(`unknown option ${arg}`);
    } else if (args.baseDir === null) {
      args.baseDir = arg;
    } else if (args.headDir === null) {
      args.headDir = arg;
    } else {
      throw new Error(`unexpected argument ${arg}`);
    }
  }
  return args;
}

function usage() {
  return "usage: node scripts/style-snapshot-diff.mjs <baseDir> <headDir> [--limit 200]";
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help || !args.baseDir || !args.headDir) {
      console.error(usage());
      process.exitCode = 1;
    } else {
      const result = compareSnapshotDirs(args.baseDir, args.headDir, { limit: args.limit });
      console.log(formatDiffReport(result, { limit: args.limit }));
      process.exitCode = result.totalDiffs === 0 ? 0 : 1;
    }
  } catch (error) {
    console.error(`[style-snapshot-diff] ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
