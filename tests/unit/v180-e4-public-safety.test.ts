import { expect, test } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

type Rules = { findSecretFindings: (body: string) => string[] };
const loadRules = async () =>
  (await import(
    /* @vite-ignore */ pathToFileURL(resolve("scripts/public-safety-rules.mjs")).href
  )) as Rules;

// v1.8.0 E4: the public safety check after the adversarial review (H-19, M-11). The samples are
// put together at run time, so this file itself holds none of them.

test("M-11 tokens in Base64 and credentials written without quotes are found", async () => {
  const { findSecretFindings } = await loadRules();
  const bearer = ["Authorization: Bearer", "abc/def+ghi=jklmnopq12"].join(" ");
  const unquoted = ["API", "_KEY=", "AbC123def456GHI789jkl0"].join("");
  expect(findSecretFindings(bearer)).toContain("Bearer credential");
  expect(findSecretFindings(unquoted)).toContain("credential assignment");
  // Names in code are not credentials.
  expect(findSecretFindings("password: passwordInput.value")).toEqual([]);
  expect(findSecretFindings("apiKey: string")).toEqual([]);
});

test("H-19 a UTF-16 text and a forward-slash user path are scanned", () => {
  const root = mkdtempSync(join(resolve(tmpdir()), "life-launcher-e4-safety-"));
  try {
    mkdirSync(join(root, "scripts"));
    for (const name of [
      "check-public-safety.mjs",
      "public-safety-rules.mjs",
      "public-safety-private-terms.mjs",
    ]) {
      copyFileSync(join("scripts", name), join(root, "scripts", name));
    }
    const run = () =>
      spawnSync(process.execPath, ["scripts/check-public-safety.mjs"], {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          PUBLIC_SAFETY_PRIVATE_TERMS: `synthetic-${process.pid}-${Date.now().toString(36)}`,
          PUBLIC_SAFETY_PRIVATE_TERMS_FILE: join(root, "no-such-list.txt"),
        },
      });
    expect(run().status).toBe(0);

    const userPath = ["C:", "Users", "someone", "notes.txt"].join("\\");
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`see ${userPath}\n`, "utf16le")]);
    writeFileSync(join(root, "notes.dat"), utf16);
    const first = run();
    expect(first.status).toBe(1);
    expect(first.stderr).toContain("notes.dat: Windows user profile path");
    rmSync(join(root, "notes.dat"));

    writeFileSync(join(root, "slash.md"), `${["C:", "Users", "someone"].join("/")}/x\n`);
    const second = run();
    expect(second.status).toBe(1);
    expect(second.stderr).toContain("slash.md: Windows user profile path");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
