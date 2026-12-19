import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import {
  binaryText,
  decodeText,
  detectTextEncoding,
  findSecretFindings,
  forbiddenAiToolFinding,
} from "./public-safety-rules.mjs";
import {
  findPrivateTermFindings,
  loadPrivateTerms,
  normalizeForSearch,
  stripInvisible,
  PRIVATE_TERMS_ENV,
  PRIVATE_TERMS_FILE_NAME,
} from "./public-safety-private-terms.mjs";

const ROOT = process.cwd();
const mode = process.argv[2];
// A Git error may contain a private path or the input itself. Do not echo it.
process.on("uncaughtException", () => {
  console.error("Public safety check stopped: unable to read input or Git metadata. Check Git access, noreply identity and the private list.");
  process.exit(1);
});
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

// v2.0.1 R3 (敵対的レビュー H-20): Git publishes a link as the text of where it points, so that
// text is what is checked (the place it points to is not followed).
function readLink(absolute) {
  return readlinkSync(absolute);
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (directory === ROOT && entry.name === ".git") continue;
    if (entry.isDirectory() && skippedDirectories.has(entry.name)) continue;
    const absolute = resolve(directory, entry.name);
    const rel = slash(relative(ROOT, absolute));
    if (entry.isDirectory()) files.push(...walk(absolute));
    else if (entry.isSymbolicLink()) files.push({ absolute, rel, link: readLink(absolute) });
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

const trackedPaths = mode ? new Set() : gitPaths(["ls-files", "-z"]);
const ignoredPaths = mode ? new Set() : gitPaths(["ls-files", "--others", "--ignored", "--exclude-standard", "-z"]);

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
        // A file that was deleted but is still in the index has nothing to scan. A link is
        // checked by the text of where it points, even when nothing is there.
        const entry = lstatSync(absolute);
        if (entry.isSymbolicLink()) {
          files.push({ absolute, rel, link: readLink(absolute) });
          continue;
        }
        if (!entry.isFile()) continue;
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

const userPathChecks = [
  [/C:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)/i, "Windows user profile path"],
  // Windows can rewrite separators in a relative link target before readlink returns it.
  [/[\\/]Users[\\/]/, "macOS user profile path"],
  [/[\\/]home[\\/]/, "Linux user profile path"],
  [/(?:^|[^A-Za-z0-9])[D]:[\\/]/im, "absolute D drive path"],
];

// Chrome names the parts of a saved MHTML like addresses at exactly "mhtml.blink"; those are not
// anyone's address. Any other address stops the check.
function emailFindings(text) {
  const addresses = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  return addresses.some((address) => address.split("@")[1].toLowerCase() !== "mhtml.blink")
    ? ["email address"]
    : [];
}

// Searched in the whole text of a binary file: only the words that are not plain ASCII (kept in
// their place, so a finding has the word's own number). Compressed data spells short ASCII words by
// chance; it does not spell Japanese ones.
const wideTerms = privateTerms.terms.map((term) =>
  /[^\u0000-\u007f]/.test(normalizeForSearch(term)) ? term : "",
);

const findings = [];
function inspectMetadata(label, raw, isPath = false) {
  const body = stripInvisible(raw.normalize("NFKC"));
  // Tauri names scaled icons with a size and a pixel ratio.
  const mailText = isPath && /^src-tauri\/icons\/\d+x\d+@\dx\.png$/.test(body)
    ? ""
    : body.replace(/[\w.+-]+@users\.noreply\.github\.com\b(?![.-])/gi, "");
  const reasons = [
    ...findPrivateTermFindings(body, privateTerms.terms),
    ...findSecretFindings(body),
    ...emailFindings(mailText),
  ];
  for (const [pattern, reason] of userPathChecks) {
    if (pattern.test(body)) reasons.push(reason);
  }
  for (const reason of reasons) findings.push(label + ": " + reason);
  return reasons.length > 0;
}

const listed = mode ? null : gitFileList();
const files = mode
  ? (await import("./public-safety-git.mjs")).gitChanges(mode, inspectMetadata)
  : listed ?? walk(ROOT);
// Include staged versions even when the working file was changed or removed later.
if (listed) {
  const changed = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMRT", "-z"], {cwd: ROOT, encoding: "utf8"});
  for (const rel of changed.split("\0").filter(Boolean)) files.push({rel, staged: true});
}

for (const { absolute, rel, link, staged, read } of files) {
  // Check the name before including it in any error, even for a forbidden file.
  if (inspectMetadata("redacted file name", rel, true)) continue;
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

  if ([".life-launcher-private-terms.txt", ".git-guard-words.txt"].includes(basename)
      || [".handoff", ".local"].includes(segments[0])
      || [".sqlite", ".sqlite3", ".db"].includes(ext)
      || lower === ".githooks/privacy-guard.sh") {
    findings.push("Local privacy or data file is prohibited");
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
  // V165 PR 4a: this scanner and its rules are scanned like every other file (no self exception).
  // A file with another or no extension (.gitignore, .nsh, LICENSE, ...) is read as text too.
  // v2.0.1 R3 (敵対的レビュー H-20 / L-16): a link is checked by where it points. Text in UTF-16 or
  // UTF-32, with or without a byte order mark, is read as text. A binary file (a picture, a font,
  // ...) is no longer passed over: the words it carries are checked for private words and user
  // paths (see binaryText), and a PNG's notes like any text.
  let body;
  if (link !== undefined) {
    body = link;
  } else {
    const bytes = read ? read() : staged
      ? execFileSync("git", ["cat-file", "blob", ":" + rel], {
          cwd: ROOT, maxBuffer: 128 * 1024 * 1024, stdio: "pipe",
        })
      : readFileSync(absolute);
    const form = detectTextEncoding(bytes);
    if (form.encoding === "binary") {
      let decoded;
      try { decoded = binaryText(bytes); } catch {
        findings.push(rel + ": unreadable binary metadata");
        continue;
      }
      const runs = stripInvisible(decoded.runs);
      const notes = stripInvisible(decoded.notes);
      const wide = decoded.wide;
      for (const label of [...emailFindings(runs), ...findSecretFindings(runs)]) {
        findings.push(rel + ": " + label + " (in the binary)");
      }
      for (const [pattern, label] of userPathChecks) {
        if (pattern.test(runs) || pattern.test(notes)) findings.push(`${rel}: ${label} (in the binary)`);
      }
      const found = new Set([
        ...findPrivateTermFindings(runs, privateTerms.terms),
        ...findPrivateTermFindings(notes, privateTerms.terms),
        ...findPrivateTermFindings(wide, wideTerms),
      ]);
      for (const label of found) findings.push(`${rel}: ${label} (in the binary)`);
      if (notes) {
        for (const label of [...emailFindings(notes), ...findSecretFindings(notes)]) {
          findings.push(`${rel}: ${label} (in the picture's notes)`);
        }
      }
      if (!textExtensions.has(ext)) continue;
      body = [bytes.toString("utf8"), ...["utf-16le", "utf-16be", "utf-32le", "utf-32be"].map(encoding => decodeText(bytes, {encoding, offset: 0}))].join("\n");
    } else body = decodeText(bytes, form);
  }
  body = stripInvisible(body);
  for (const fragment of allowedUserPathFragments.get(rel) ?? []) {
    // A sample is also allowed as it is written inside a JSON, TS or Rust string ("\\").
    body = body.replaceAll(fragment, "[GENERIC_PATH_TEST]");
    body = body.replaceAll(fragment.replaceAll("\\", "\\\\"), "[GENERIC_PATH_TEST]");
  }
  for (const [pattern, label] of userPathChecks) {
    if (pattern.test(body)) findings.push(`${rel}: ${label}`);
  }
  for (const label of emailFindings(body)) findings.push(`${rel}: ${label}`);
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
if (mode) process.exit(0);
console.log(`Public safety check passed: ${files.length} files scanned, 0 blockers.`);
console.log(
  `Private words: ${privateTerms.terms.length} from ${privateTerms.sources.join(" + ")}` +
    (privateTerms.tooShort ? ` (${privateTerms.tooShort} lines shorter than 3 characters skipped)` : "") +
    ".",
);
console.log(
  `Exact generic path-test exceptions: ${allowedUserPathFragments.size} files; exact internal-artifact exceptions: ${allowedInternalArtifactPaths.size} paths; no global scanner exclusions.`,
);
