import { expect, test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// v1.6.7 R6: a tag or branch name can be moved to other code later, and the verify job holds the
// private word list. Every action is called by a full 40-character commit; the name stays as a
// comment at the end of the line.
const WORKFLOWS = ".github/workflows";

test("every uses: in the workflows points at a full commit", () => {
  const files = readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name));
  expect(files.length).toBeGreaterThan(0);
  const uses = files.flatMap((name) =>
    readFileSync(join(WORKFLOWS, name), "utf8")
      .split(/\r?\n/)
      .filter((line) => /^\s*-?\s*uses:/.test(line))
      .map((line) => ({ name, line: line.trim() })),
  );
  expect(uses.length).toBeGreaterThan(0);
  for (const { name, line } of uses) {
    expect(line, `${name}: ${line}`).toMatch(/uses: [^@\s]+@[0-9a-f]{40}(\s+#\s*\S+)?$/);
  }
});
