import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findSecretFindings, forbiddenAiToolFinding, isForbiddenAiToolPath } from "./public-safety-rules.mjs";

// Build fake values at runtime so this test file itself does not contain a
// complete credential-shaped string that the audit would flag.
const fake = (...parts) => parts.join("");

test("URL embedded credentials are found", () => {
  const body = fake("https://", "fake-user", ":", "fake-pass", "@", "example.test");
  assert.ok(findSecretFindings(body).includes("URL embedded credential"));
  assert.deepEqual(findSecretFindings(fake("https://", "example.test", "/path")), []);
});

for (const prefix of ["gho_", "ghu_", "ghs_", "ghr_"]) {
  test(`${prefix} tokens are found`, () => {
    const body = fake(prefix, "A".repeat(24));
    assert.ok(findSecretFindings(body).includes("GitHub token"));
    assert.deepEqual(findSecretFindings(fake(prefix, "short")), []);
  });
}

test("Anthropic keys are found, including the existing sk- check", () => {
  const body = fake("sk-ant-", "fake".repeat(4));
  assert.ok(findSecretFindings(body).includes("Anthropic API key"));
  assert.deepEqual(findSecretFindings(fake("sk-ant-", "short")), []);
});

test("Authorization token and Basic values are found", () => {
  const tokenBody = fake("Authorization: ", "token ", "fake-token-value");
  const basicBody = fake("Authorization: ", "Basic ", "ZmFrZTpmYWtl");
  assert.ok(findSecretFindings(tokenBody).includes("Authorization credential"));
  assert.ok(findSecretFindings(basicBody).includes("Authorization credential"));
  assert.deepEqual(findSecretFindings(fake("Authorization: ", "Bearer ", "short")), []);
});

test("command-line password, token and api-key values are found", () => {
  for (const flag of ["--password", "--token", "--api-key"]) {
    assert.ok(
      findSecretFindings(fake(flag, " ", "fake-value")).includes("command-line credential"),
      flag,
    );
    assert.deepEqual(findSecretFindings(flag), [], flag);
  }
});

test("plain URLs and short values do not match", () => {
  assert.deepEqual(findSecretFindings(fake("https://", "example.test", "/a:b@c")), []);
  assert.deepEqual(findSecretFindings(fake("sk-", "short")), []);
});

test("AI tool configuration paths are forbidden", () => {
  for (const path of [
    ".claude/settings.local.json",
    ".claude/settings.json",
    ".commandcode/settings.local.json",
    ".cursor/rules.md",
    ".codex/config.json",
    "nested/.claude/settings.extra.json",
  ]) {
    assert.equal(isForbiddenAiToolPath(path), true, path);
  }
  for (const path of [".claude/other.json", "src/App.tsx", "docs/archive/reports/security/secret-guard.md"]) {
    assert.equal(isForbiddenAiToolPath(path), false, path);
  }
});

test("tracked AI tool files fail even when ignored; ignored untracked files are skipped", () => {
  const path = ".claude/settings.local.json";
  assert.equal(forbiddenAiToolFinding(path, new Set([path]), new Set([path])), "tracked");
  assert.equal(forbiddenAiToolFinding(path, new Set(), new Set([path])), null);
  assert.equal(forbiddenAiToolFinding(path, new Set(), new Set()), "prohibited");
  assert.equal(forbiddenAiToolFinding("src/App.tsx", new Set(), new Set()), null);
});

// V165 PR 4a: personal words live only outside the repository; the scan stops without them.
import {
  containsPrivateTerm,
  findPrivateTermFindings,
  loadPrivateTerms,
  parsePrivateTerms,
} from "./public-safety-private-terms.mjs";

test("the rules and the scanner carry no personal word, not even as a sample", () => {
  // The only personal checks are the ones read from the private list at run time.
  for (const file of ["scripts/check-public-safety.mjs", "scripts/public-safety-rules.mjs"]) {
    const body = readFileSync(file, "utf8");
    assert.doesNotMatch(body, /known local username|prior-use external URL/, file);
    assert.doesNotMatch(body, /\bSELF\b/, `${file} must not skip itself`);
  }
});

test("the list is read from the file and the environment, one word per line", () => {
  const folder = mkdtempSync(join(tmpdir(), "ll-private-terms-"));
  try {
    const file = join(folder, "list.txt");
    writeFileSync(file, "# comment\nSyntheticName\n\nab\nsynthetic.example\n");
    const loaded = loadPrivateTerms(
      {
        PUBLIC_SAFETY_PRIVATE_TERMS_FILE: file,
        PUBLIC_SAFETY_PRIVATE_TERMS: "syntheticname\nAnother Word",
      },
      folder,
    );
    assert.deepEqual(loaded.terms, ["SyntheticName", "synthetic.example", "Another Word"]);
    assert.equal(loaded.tooShort, 1);
    assert.deepEqual(loaded.sources, ["file", "PUBLIC_SAFETY_PRIVATE_TERMS"]);
    assert.deepEqual(parsePrivateTerms(" a \r\n#x\r\nb"), ["a", "b"]);
    assert.deepEqual(loadPrivateTerms({}, folder).terms, []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a word is found on its own, not inside a longer word or a checksum", () => {
  assert.equal(containsPrivateTerm("by SyntheticName.", "syntheticname"), true);
  assert.equal(containsPrivateTerm("C:\\x\\syntheticname\\y", "SyntheticName"), true);
  assert.equal(containsPrivateTerm("checksum 1a2bsyntheticname9f", "syntheticname"), false);
  assert.equal(containsPrivateTerm("https://synthetic.example/page", "synthetic.example"), true);
  assert.deepEqual(findPrivateTermFindings("a SyntheticName b", ["other", "syntheticname"]), [
    "private term #2 from the private list",
  ]);
});

// v1.6.7 R6: "_" and characters outside ASCII are word boundaries.
test("a word is found inside a Japanese sentence and when joined with _", () => {
  const japaneseWord = ["合成", "太郎"].join("");
  assert.equal(containsPrivateTerm(`これは${japaneseWord}の物`, japaneseWord), true);
  assert.equal(containsPrivateTerm(fake("synthname", "_notes"), "synthname"), true);
  assert.equal(containsPrivateTerm(fake("notes_", "synthname"), "synthname"), true);
  assert.equal(containsPrivateTerm(fake("synthnames"), "synthname"), false);
});

const runScan = (env) =>
  spawnSync(process.execPath, ["scripts/check-public-safety.mjs"], {
    encoding: "utf8",
    env: { ...process.env, PUBLIC_SAFETY_PRIVATE_TERMS: "", ...env },
  });

// A word made at run time, so no file in the repository contains it.
const runtimeWord = () => `synthetic-${process.pid}-${Date.now().toString(36)}`;

test("the scan stops when the private list is missing, and passes with one", () => {
  const word = runtimeWord();
  const folder = mkdtempSync(join(tmpdir(), "ll-private-terms-"));
  try {
    const missing = runScan({ PUBLIC_SAFETY_PRIVATE_TERMS_FILE: join(folder, "none.txt") });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /private word list is missing or empty/);
    const listed = runScan({
      PUBLIC_SAFETY_PRIVATE_TERMS_FILE: join(folder, "none.txt"),
      PUBLIC_SAFETY_PRIVATE_TERMS: word,
    });
    assert.equal(listed.status, 0, listed.stderr);
    assert.equal(listed.stdout.includes(word), false);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// --- Which files the check scans ---------------------------------------------------------
// The check reads the list of files from Git (tracked files plus new files that are not ignored)
// when it runs at the top of a work tree, so ignored work files are not scanned.

const script = new URL("./check-public-safety.mjs", import.meta.url);
const rules = new URL("./public-safety-rules.mjs", import.meta.url);
const privateTerms = new URL("./public-safety-private-terms.mjs", import.meta.url);

function makeRepository() {
  const root = mkdtempSync(join(tmpdir(), "ll-public-check-"));
  mkdirSync(join(root, "scripts"));
  copyFileSync(script, join(root, "scripts/check-public-safety.mjs"));
  copyFileSync(rules, join(root, "scripts/public-safety-rules.mjs"));
  copyFileSync(privateTerms, join(root, "scripts/public-safety-private-terms.mjs"));
  const git = (...args) =>
    spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(git("init", "-q").status, 0);
  writeFileSync(join(root, ".gitignore"), "ignored-work/\n");
  writeFileSync(join(root, "README.md"), "# Synthetic repository\n");
  return {
    root,
    run: () =>
      spawnSync(process.execPath, ["scripts/check-public-safety.mjs"], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, PUBLIC_SAFETY_PRIVATE_TERMS: runtimeWord() },
      }),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

// Build values at runtime so this file does not hold a complete blocker-shaped string.
const blockerPath = fake("D", ":", "\\", "work", "\\", "note.txt");

test("work files that Git ignores are not scanned", () => {
  const repository = makeRepository();
  try {
    mkdirSync(join(repository.root, "ignored-work"));
    writeFileSync(join(repository.root, "ignored-work/run-record.json"), `{"path":"${blockerPath.replaceAll("\\", "\\\\")}"}`);
    const result = repository.run();
    assert.equal(result.status, 0, result.stderr);
    // .gitignore, README.md and the three scripts. The ignored run record is not counted.
    assert.match(result.stdout, /\b5 files scanned/);
  } finally {
    repository.cleanup();
  }
});

test("a new file that Git does not ignore is still scanned", () => {
  const repository = makeRepository();
  try {
    writeFileSync(join(repository.root, "notes.txt"), `see ${blockerPath}\n`);
    const result = repository.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /notes\.txt: absolute D drive path/);
    rmSync(join(repository.root, "notes.txt"));
    assert.equal(repository.run().status, 0);
  } finally {
    repository.cleanup();
  }
});

// v1.6.7 R6: what used to slip through the content checks.
test("a user profile path written with doubled backslashes is stopped", () => {
  const repository = makeRepository();
  try {
    const escaped = fake("C:", "\\\\", "Users", "\\\\", "x");
    writeFileSync(join(repository.root, "data.json"), `{"path":"${escaped}"}\n`);
    const result = repository.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /data\.json: Windows user profile path/);
  } finally {
    repository.cleanup();
  }
});

test("a file without a known extension is read unless it holds a zero byte", () => {
  const repository = makeRepository();
  try {
    const address = fake("someone", "@", "example", ".test");
    writeFileSync(join(repository.root, "installer.nsh"), `; contact ${address}\n`);
    writeFileSync(
      join(repository.root, "image.bin"),
      Buffer.concat([Buffer.from([0x89, 0x00, 0x01]), Buffer.from(` ${address}`)]),
    );
    writeFileSync(
      join(repository.root, "page.mhtml"),
      `Content-ID: <${fake("frame-body", "@", "mhtml", ".blink")}>\n`,
    );
    const result = repository.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /installer\.nsh: email address/);
    assert.doesNotMatch(result.stderr, /image\.bin/);
    assert.doesNotMatch(result.stderr, /page\.mhtml/);
  } finally {
    repository.cleanup();
  }
});

test("a tracked file in a deeper folder named like a build folder is scanned", () => {
  const repository = makeRepository();
  try {
    mkdirSync(join(repository.root, "docs", "target"), { recursive: true });
    writeFileSync(
      join(repository.root, "docs", "target", "note.md"),
      `mail ${fake("someone", "@", "example", ".test")}\n`,
    );
    const result = repository.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /docs\/target\/note\.md: email address/);
  } finally {
    repository.cleanup();
  }
});

test("outside a Git work tree every file under the folder is scanned", () => {
  const root = mkdtempSync(join(tmpdir(), "ll-public-check-plain-"));
  try {
    mkdirSync(join(root, "scripts"));
    copyFileSync(script, join(root, "scripts/check-public-safety.mjs"));
    copyFileSync(rules, join(root, "scripts/public-safety-rules.mjs"));
    copyFileSync(privateTerms, join(root, "scripts/public-safety-private-terms.mjs"));
    writeFileSync(join(root, "notes.txt"), `see ${blockerPath}\n`);
    const result = spawnSync(process.execPath, ["scripts/check-public-safety.mjs"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PUBLIC_SAFETY_PRIVATE_TERMS: runtimeWord() },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /notes\.txt: absolute D drive path/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
