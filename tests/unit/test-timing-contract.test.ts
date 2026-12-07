import { expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// V165 PR 3 (§3-3 item 3): the scan is recursive over the whole tests/ tree. Step E2 will split the
// Playwright layer into tests/e2e/core and tests/e2e/regression; scanning the tree means those
// directories (and the shared helpers next to them) are covered before the move, not after it.

const TEST_ROOT = "tests";
const CONTRACT_FILE = "test-timing-contract.test.ts";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") || path.endsWith(".tsx") ? [path] : [];
  });
}

const files = sourceFiles(TEST_ROOT);
const specs = files.filter((file) => file.endsWith(".spec.ts"));

// V151-S1: timing-dependent sleeps in Playwright tests caused intermittent CI failures across runs.
// Fixed sleeps (waitForTimeout) are forbidden under tests/, and setTimeout is only allowed inside
// simulated-latency stubs with an explicit "// simulated-latency" comment on the same line.
test("every Playwright spec and shared helper avoids fixed sleeps", () => {
  // A quiet guard: the recursive walk must actually find the Playwright layer.
  expect(specs.length).toBeGreaterThan(20);
  // The helpers live next to the specs and are scanned too.
  expect(files.some((file) => file.endsWith("tauriMock.ts"))).toBe(true);

  const waitForTimeoutHits: string[] = [];
  const unmarkedSetTimeoutHits: string[] = [];

  for (const file of files) {
    if (file.endsWith(CONTRACT_FILE)) continue;
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.includes("waitForTimeout(")) {
        waitForTimeoutHits.push(`${file}:${index + 1}`);
      }
      if (line.includes("setTimeout(") && !/\/\/\s*simulated-latency\b/.test(line)) {
        unmarkedSetTimeoutHits.push(`${file}:${index + 1}`);
      }
    });
  }

  expect(waitForTimeoutHits, "waitForTimeout( is forbidden under tests/").toEqual([]);
  expect(
    unmarkedSetTimeoutHits,
    "setTimeout( without // simulated-latency is forbidden under tests/",
  ).toEqual([]);
});

// V151-S8: the bundled fonts load by Unicode range, so `document.fonts.ready` alone can let a test
// measure text in a fallback face. Every spec that measures geometry or compares screenshots must
// call waitForBundledFonts at least once — wherever it lives under tests/.
test("specs that measure layout or compare screenshots wait for the bundled fonts", () => {
  expect(specs.length).toBeGreaterThan(20);
  const missing = specs.filter((file) => {
    if (file.endsWith(CONTRACT_FILE)) return false;
    const source = readFileSync(file, "utf8");
    const measures = /boundingBox\(|getBoundingClientRect|toHaveScreenshot/.test(source);
    return measures && !source.includes("waitForBundledFonts(");
  });
  expect(missing, "specs that measure text must call waitForBundledFonts(page)").toEqual([]);
});
