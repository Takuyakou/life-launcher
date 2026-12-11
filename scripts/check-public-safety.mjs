import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { findSecretFindings, forbiddenAiToolFinding } from "./public-safety-rules.mjs";
import {
  findPrivateTermFindings,
  loadPrivateTerms,
  PRIVATE_TERMS_ENV,
  PRIVATE_TERMS_FILE_NAME,
} from "./public-safety-private-terms.mjs";

const ROOT = process.cwd();
const skippedDirectories = new Set([
  ".git",
  "node_modules",
  "dist",
  "dist-qa",
  "target",
  "release",
  "release-candidate",
  ".local-evaluation",
  "test-results",
  "playwright-report",
  "blob-report",
]);
const textExtensions = new Set([
  ".cjs", ".css", ".html", ".js", ".json", ".lock", ".md", ".mjs",
  ".ps1", ".rs", ".svg", ".toml", ".ts", ".tsx", ".txt", ".yml", ".yaml",
]);
const blockedArtifactExtensions = new Set([
  ".7z", ".exe", ".key", ".msi", ".p12", ".pdb", ".pem", ".pfx", ".rar", ".zip",
]);
// V165 PR 4a: this file is scanned too, so the allowed samples are put together at run time and
// never appear here as a whole path or address.
const allowedUserPathFragments = new Map([
  ["src-tauri/src/commands/drop.rs", [["C:", "Users", "Me", "Desktop", "Sample App.lnk"].join("\\")]],
  // V170 R3: icons.rs became icons/mod.rs and icons/web.rs; each keeps only the samples it holds.
  [
    "src-tauri/src/commands/icons/mod.rs",
    [
      ["C:", "Users", "Me", "Desktop", "App.lnk"].join("/"),
      ["test", "example.com"].join("@"),
    ],
  ],
  ["src-tauri/src/commands/icons/web.rs", [["secret", "example.com"].join("@")]],
  ["package-lock.json", [["i", "izs.me"].join("@")]],
]);
const allowedInternalArtifactPaths = new Set([
  "docs/archive/phases/phase6/00-visual-baseline.md",
  "docs/archive/phases/phase7.2/00-baseline.md",
  "docs/archive/phases/phase7.2/00-timer-size-baseline.md",
  "docs/archive/phases/phase8.2/00-baseline-audit.md",
  "docs/archive/phases/phase9/00-baseline.md",
  // User-approved exact synthetic outputs; content checks still run below.
  ...[
    "main-standard", "main-large", "main-xlarge", "main-min", "main-running", "timer-expanded",
    "today-picker", "settings-basic", "mini-idle", "mini-running", "records-review",
    "records-week", "records-all",
  ].map((name) => `docs/archive/phases/phase9/baseline-v1.3.4/${name}.png`),
  ...[1920, 1440, 1366, 1000, 860].flatMap((width) => [
    `docs/archive/phases/phase7.2/screenshots/baseline/timer-${width}.json`,
    ...["idle", "hover", "focus", "running"].map(
      (state) => `docs/archive/phases/phase7.2/screenshots/baseline/timer-${width}-${state}.png`,
    ),
  ]),
]);

function slash(path) {
  return path.replaceAll("\\", "/");
}

function extension(path) {
  const name = path.split("/").at(-1) ?? path;
  const index = name.lastIndexOf(".");
  return index < 0 ? "" : name.slice(index).toLowerCase();
}

function decodeUtf16(bytes) {
  if (bytes[0] === 0xff) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  // Big endian: swap each pair, then read it as little endian.
  const body = bytes.subarray(2);
  const swapped = Buffer.from(body.subarray(0, body.length - (body.length % 2)));
  swapped.swap16();
  return new TextDecoder("utf-16le").decode(swapped);
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (directory === ROOT && entry.name === ".git") continue;
    if (entry.isDirectory() && skippedDirectories.has(entry.name)) continue;
    const absolute = resolve(directory, entry.name);
    const rel = slash(relative(ROOT, absolute));
    if (entry.isDirectory()) files.push(...walk(absolute));
    else if (entry.isFile()) files.push({ absolute, rel });
  }
  return files;
}

function gitPaths(args) {
  try {
    return new Set(
      execFileSync("git", args, {
        cwd: ROOT,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      })
        .split("\0")
        .filter(Boolean)
        .map((path) => slash(path).toLowerCase()),
    );
  } catch {
    return new Set();
  }
}

// V165 PR 4a: personal words come only from outside the repository. No list, no pass.
const privateTerms = loadPrivateTerms();
if (privateTerms.terms.length === 0) {
  console.error(
    [
      "Public safety check stopped: the private word list is missing or empty.",
      `Put one word per line in ~/${PRIVATE_TERMS_FILE_NAME} (outside the repository),`,
      `or set ${PRIVATE_TERMS_ENV} (in CI: the GitHub Secret of the same name).`,
      "Never write those words in the repository, not even as samples.",
    ].join("\n"),
  );
  process.exit(1);
}

const trackedPaths = gitPaths(["ls-files", "-z"]);
const ignoredPaths = gitPaths(["ls-files", "--others", "--ignored", "--exclude-standard", "-z"]);

function sameDirectory(a, b) {
  try {
    const left = realpathSync.native(a);
    const right = realpathSync.native(b);
    return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
  } catch {
    return false;
  }
}

// Only what Git publishes is checked: tracked files plus new files that are not ignored.
// Work files that Git ignores (tool caches, local run records) never leave this folder, so they
// are not scanned. Outside the top of a Git work tree (for example a temporary copy of this
// script), there is no such list and every file under the folder is scanned.
function gitFileList() {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: ROOT,
      encoding: "utf8",
    }).trim();
    if (!top || !sameDirectory(top, ROOT)) return null;
    const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
      .split("\0")
      .filter(Boolean);
    const files = [];
    for (const path of new Set(listed)) {
      const rel = slash(path);
      const directories = rel.split("/").slice(0, -1);
      // Build output folders are made at the top; a tracked file in a deeper folder of the same
      // name (docs/target/...) is still scanned. v1.8.0 E4 (敵対的レビュー H-19): a file that Git
      // tracks is scanned wherever it is (one added with `git add -f` under release-candidate/
      // would be published).
      if (
        directories.length > 0 &&
        skippedDirectories.has(directories[0]) &&
        !trackedPaths.has(rel.toLowerCase())
      ) {
        continue;
      }
      const absolute = resolve(ROOT, rel);
      try {
        // A file that was deleted but is still in the index has nothing to scan.
        if (!statSync(absolute).isFile()) continue;
      } catch {
        continue;
      }
      files.push({ absolute, rel });
    }
    return files;
  } catch {
    return null;
  }
}

const findings = [];
const files = gitFileList() ?? walk(ROOT);

for (const { absolute, rel } of files) {
  const lower = rel.toLowerCase();
  const ext = extension(rel);
  const segments = lower.split("/");
  const basename = segments.at(-1) ?? lower;

  const forbiddenAiTool = forbiddenAiToolFinding(rel, trackedPaths, ignoredPaths);
  if (forbiddenAiTool) {
    findings.push(
      forbiddenAiTool === "tracked"
        ? `${rel}: AI tool configuration file is tracked`
        : `${rel}: AI tool configuration file is prohibited`,
    );
    continue;
  }

  if (segments.includes(".git")) findings.push(`${rel}: Git metadata is prohibited`);
  if (blockedArtifactExtensions.has(ext)) findings.push(`${rel}: packaged artifact is prohibited`);
  if (["config.json", "sessions.jsonl", "notes.json"].includes(basename)) {
    findings.push(`${rel}: runtime data filename is prohibited`);
  }
  if (segments.some((part) => ["backup", "backups", "logs"].includes(part))) {
    findings.push(`${rel}: runtime data directory is prohibited`);
  }
  if (
    /work-report|ui-audit|security-audit|private-screenshot|baseline|before-after/.test(lower) &&
    !allowedInternalArtifactPaths.has(lower)
  ) {
    findings.push(`${rel}: internal report or historical artifact is prohibited`);
  }
  if (basename === ".env" || (basename.startsWith(".env.") && basename !== ".env.example")) {
    findings.push(`${rel}: environment file is prohibited`);
  }
  // V165 PR 4a: a private word in a file or folder name is stopped too.
  for (const label of findPrivateTermFindings(rel, privateTerms.terms)) {
    findings.push(`${rel}: ${label} (in the path)`);
  }
  // V165 PR 4a: this scanner and its rules are scanned like every other file (no self exception).
  // A file with another or no extension (.gitignore, .nsh, LICENSE, ...) is read as text too,
  // unless its first 8000 bytes hold a zero byte (images, fonts, ...).
  const bytes = readFileSync(absolute);
  // v1.8.0 E4 (敵対的レビュー H-19): a UTF-16 text (with its byte order mark) is read as text; its
  // zero bytes no longer make it look like a picture and skip the check.
  const utf16 =
    bytes.length >= 2 &&
    ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff));
  if (!utf16 && !textExtensions.has(ext) && bytes.subarray(0, 8000).includes(0)) continue;

  let body = utf16 ? decodeUtf16(bytes) : bytes.toString("utf8");
  for (const fragment of allowedUserPathFragments.get(rel) ?? []) {
    // A sample is also allowed as it is written inside a JSON, TS or Rust string ("\\").
    body = body.replaceAll(fragment, "[GENERIC_PATH_TEST]");
    body = body.replaceAll(fragment.replaceAll("\\", "\\\\"), "[GENERIC_PATH_TEST]");
  }
  const checks = [
    [/C:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)/i, "Windows user profile path"],
    [/[\/]Users[\/]/, "macOS user profile path"],
    [/[\/]home[\/]/, "Linux user profile path"],
    [/(?:^|[^A-Za-z0-9])[D]:\\/im, "absolute D drive path"],
  ];
  for (const [pattern, label] of checks) {
    if (pattern.test(body)) findings.push(`${rel}: ${label}`);
  }
  // Chrome names the parts of a saved MHTML like addresses at exactly "mhtml.blink"; those are not
  // anyone's address. Any other address stops the check.
  const addresses = body.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  if (addresses.some((address) => address.split("@")[1].toLowerCase() !== "mhtml.blink")) {
    findings.push(`${rel}: email address`);
  }
  for (const label of findSecretFindings(body)) {
    findings.push(`${rel}: ${label}`);
  }
  for (const label of findPrivateTermFindings(body, privateTerms.terms)) {
    findings.push(`${rel}: ${label}`);
  }
}

if (findings.length > 0) {
  console.error(`Public safety check failed with ${findings.length} finding(s):`);
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}
console.log(`Public safety check passed: ${files.length} files scanned, 0 blockers.`);
console.log(
  `Private words: ${privateTerms.terms.length} from ${privateTerms.sources.join(" + ")}` +
    (privateTerms.tooShort ? ` (${privateTerms.tooShort} lines shorter than 3 characters skipped)` : "") +
    ".",
);
console.log(
  `Exact generic path-test exceptions: 2 files; exact internal-artifact exceptions: ${allowedInternalArtifactPaths.size} paths; no global scanner exclusions.`,
);
