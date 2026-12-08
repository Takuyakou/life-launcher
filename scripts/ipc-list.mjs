// V170 R1: the IPC surface of the Rust side, to compare before and after moving code around.
//
// Lists the names in lib.rs's `generate_handler![...]` and, for every `#[tauri::command]` function
// under src-tauri/src, its name, parameters (name and type text) and return type text, sorted by
// name. The file a command lives in is not part of the list, so moving a command does not show.
//
// Pure functions (importable from the Vitest suite) + a CLI:
//   node scripts/ipc-list.mjs                    print the list as JSON
//   node scripts/ipc-list.mjs --compare <ref>    compare with the files at a git ref; exit 1 on a difference

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const RUST_ROOT = "src-tauri/src";
const LIB_FILE = `${RUST_ROOT}/lib.rs`;

/** One spacing for type text: single spaces, and none next to punctuation. */
export function normalizeType(text) {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/ ?([^\w\s']) ?/g, "$1");
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

/** Index of the bracket that closes the one at `open`, counting (), [], {} and <> (not `->`). */
function closingIndex(text, open) {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const char = text[index];
    if (char === "-" && text[index + 1] === ">") {
      index += 1;
      continue;
    }
    if ("([{<".includes(char)) depth += 1;
    else if (")]}>".includes(char)) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "-" && text[index + 1] === ">") {
      index += 1;
      continue;
    }
    if ("([{<".includes(char)) depth += 1;
    else if (")]}>".includes(char)) depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** The `#[tauri::command]` functions in one Rust source text. */
export function parseCommands(source) {
  const commands = [];
  const attribute = /#\[tauri::command(?:\(([^)]*)\))?\]/g;
  for (let match = attribute.exec(source); match; match = attribute.exec(source)) {
    const rest = source.slice(match.index + match[0].length);
    const head = /^\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(async\s+)?fn\s+(\w+)\s*/.exec(
      rest,
    );
    if (!head) throw new Error(`no function after ${match[0]} at offset ${match.index}`);
    let cursor = head[0].length;
    if (rest[cursor] === "<") cursor = closingIndex(rest, cursor) + 1;
    while (/\s/.test(rest[cursor] ?? "")) cursor += 1;
    if (rest[cursor] !== "(") throw new Error(`no parameter list for ${head[2]}`);
    const close = closingIndex(rest, cursor);
    const params = splitTopLevel(stripComments(rest.slice(cursor + 1, close)))
      .map((param) => param.replace(/#\[[^\]]*\]\s*/g, ""))
      .map((param) => {
        const colon = param.indexOf(":");
        return {
          name: param
            .slice(0, colon)
            .trim()
            .replace(/^mut\s+/, ""),
          type: normalizeType(param.slice(colon + 1)),
        };
      });
    const tail = stripComments(rest.slice(close + 1, rest.indexOf("{", close)));
    const arrow = tail.split(/\bwhere\b/)[0] ?? "";
    const returns = normalizeType(arrow.replace(/^\s*->/, ""));
    commands.push({
      name: head[2],
      ...(match[1] ? { options: match[1].trim() } : {}),
      async: Boolean(head[1]),
      params,
      returns,
    });
  }
  return commands;
}

/** The names in `generate_handler![...]` (last path segment = the name JS calls). */
export function parseHandlerNames(source) {
  const start = source.indexOf("generate_handler!");
  if (start < 0) throw new Error("generate_handler! not found");
  const open = source.indexOf("[", start);
  const close = closingIndex(source, open);
  return splitTopLevel(stripComments(source.slice(open + 1, close)))
    .map((entry) => entry.split("::").pop().trim())
    .sort();
}

const byName = (a, b) =>
  a.name.localeCompare(b.name) || JSON.stringify(a).localeCompare(JSON.stringify(b));

/** Build the list from { path: source } (paths under src-tauri/src, lib.rs included). */
export function buildIpcList(files) {
  const lib = files[LIB_FILE];
  if (lib === undefined) throw new Error(`${LIB_FILE} not found`);
  const commands = Object.values(files).flatMap((source) => parseCommands(source));
  return { handler: parseHandlerNames(lib), commands: commands.sort(byName) };
}

/** The lines that are only on one side, as "- base" / "+ head". */
export function compareIpcLists(base, head) {
  const lines = (list) => [
    ...list.handler.map((name) => `handler ${name}`),
    ...list.commands.map((command) => `command ${JSON.stringify(command)}`),
  ];
  const count = (items) => {
    const map = new Map();
    for (const item of items) map.set(item, (map.get(item) ?? 0) + 1);
    return map;
  };
  const baseCounts = count(lines(base));
  const headCounts = count(lines(head));
  const differences = [];
  for (const [line, n] of baseCounts) {
    for (let index = headCounts.get(line) ?? 0; index < n; index += 1)
      differences.push(`- ${line}`);
  }
  for (const [line, n] of headCounts) {
    for (let index = baseCounts.get(line) ?? 0; index < n; index += 1)
      differences.push(`+ ${line}`);
  }
  return differences;
}

function readWorkingFiles(root) {
  const files = {};
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".rs")) {
        files[relative(root, path).split(sep).join("/")] = readFileSync(path, "utf8");
      }
    }
  };
  walk(join(root, RUST_ROOT));
  return files;
}

function readRefFiles(root, ref) {
  const git = (args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const files = {};
  for (const path of git(["ls-tree", "-r", "--name-only", ref, "--", RUST_ROOT]).split("\n")) {
    if (path.endsWith(".rs")) files[path] = git(["show", `${ref}:${path}`]);
  }
  return files;
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const root = process.cwd();
    const head = buildIpcList(readWorkingFiles(root));
    const compareAt = process.argv.indexOf("--compare");
    if (compareAt < 0) {
      console.log(JSON.stringify(head, null, 2));
    } else {
      const ref = process.argv[compareAt + 1];
      if (!ref) throw new Error("usage: node scripts/ipc-list.mjs --compare <ref>");
      const base = buildIpcList(readRefFiles(root, ref));
      const differences = compareIpcLists(base, head);
      console.log(
        `ipc-list: ${head.handler.length} handler names, ${head.commands.length} commands; ` +
          `${differences.length} difference(s) against ${ref}`,
      );
      for (const line of differences) console.log(line);
      process.exitCode = differences.length > 0 ? 1 : 0;
    }
  } catch (error) {
    console.error(`[ipc-list] ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
