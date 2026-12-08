// V170 S0-1: before/after computed-style comparison.
//
//   npm run style:compare -- --base <ref> [--grep <pattern>] [--keep]
//
// 1. Checks <ref>, builds a detached worktree of it in the OS temp folder, and links this
//    repository's node_modules into that worktree with a Windows junction (so the base side runs
//    with the same dependencies without a second install).
// 2. Copies the snapshot spec and its support files from the working tree into the worktree, so
//    both sides take the same scenes; the app itself stays at <ref> on the base side.
// 3. Runs the snapshot spec for the head side (this working tree) and for the base side
//    (the worktree), writing one JSON file per scene into temp folders, and compares them.
// 4. Exits 0 when nothing differs, 1 when anything differs (or a run fails).
//
// Windows safety: the junction into node_modules is only ever unlinked as a link. It is never
// removed with a recursive delete, and the worktree is only removed after the link is gone.

import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compareSnapshotDirs, formatDiffReport } from "./style-snapshot-diff.mjs";

const repoRoot = resolve(import.meta.dirname, "..");
// Forward slashes: the Playwright CLI compares its positional arguments as regular expressions,
// and a backslash path on Windows is not a literal separator there.
const SPEC_RELATIVE = "tests/e2e/manual/style-snapshot.spec.ts";
const SUPPORT_RELATIVE = "tests/e2e/support";

function log(message) {
  console.log(`[style-compare] ${message}`);
}

function fail(message) {
  console.error(`[style-compare] ${message}`);
}

function usage() {
  return `usage: npm run style:compare -- --base <ref> [--grep <pattern>] [--keep]

  --base <ref>    commit / branch / tag to compare the working tree against (required)
  --grep <text>   Playwright grep for the snapshot scenes (default: @style)
  --keep          keep the temporary snapshot folders after the run and print their path`;
}

function parseArgs(argv) {
  const args = { base: null, grep: "@style", keep: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--base") {
      args.base = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === "--grep") {
      args.grep = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === "--keep") {
      args.keep = true;
    } else if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (args.help) return args;
  if (!args.base) throw new Error(`--base <ref> is required\n${usage()}`);
  if (!args.grep) throw new Error("--grep needs a pattern");
  return args;
}

function git(args, { cwd = repoRoot, stdio = "inherit" } = {}) {
  return spawnSync("git", args, { cwd, stdio });
}

function runNode(args, { cwd, env }) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: "inherit",
    });
    child.on("error", (error) => {
      fail(`could not start the snapshot run: ${error.message}`);
      resolvePromise(1);
    });
    child.on("exit", (code, signal) => {
      resolvePromise(signal ? 1 : (code ?? 1));
    });
  });
}

const state = {
  tempRoot: null,
  worktreeDir: null,
  nodeModulesLink: null,
  keepOut: false,
  cleaned: false,
};

function removeNodeModulesJunction() {
  const link = state.nodeModulesLink;
  if (!link || !existsSync(link)) return;
  try {
    if (lstatSync(link).isSymbolicLink()) unlinkSync(link);
  } catch (error) {
    fail(
      `could not unlink the node_modules junction: ${error instanceof Error ? error.message : error}`,
    );
  }
  if (existsSync(link)) {
    const result = spawnSync("cmd", ["/c", "rmdir", link], { stdio: "ignore" });
    if (result.status !== 0) {
      fail("could not remove the node_modules junction; leaving the worktree in place");
    }
  }
}

function removeWorktree() {
  const worktree = state.worktreeDir;
  if (!worktree || !existsSync(worktree)) return;
  const link = state.nodeModulesLink;
  if (link && existsSync(link)) {
    fail(`refusing to remove the worktree while its node_modules link is still there: ${link}`);
    return;
  }
  const removed = git(["worktree", "remove", "--force", worktree]);
  if (removed.status !== 0 && existsSync(worktree)) {
    // The link is already gone, so a plain recursive remove is safe here.
    try {
      rmSync(worktree, { recursive: true, force: true });
    } catch (error) {
      fail(
        `could not remove the temporary worktree: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  git(["worktree", "prune"], { stdio: "ignore" });
}

function cleanup() {
  if (state.cleaned) return;
  state.cleaned = true;
  removeNodeModulesJunction();
  removeWorktree();
  if (state.nodeModulesLink && existsSync(state.nodeModulesLink)) {
    // A recursive delete would walk through the junction into the real node_modules.
    fail(`the node_modules junction is still there; leaving ${state.tempRoot} for manual cleanup`);
    return;
  }
  if (state.tempRoot && existsSync(state.tempRoot) && state.keepOut) {
    log(`snapshots kept in ${join(state.tempRoot, "out")}`);
  }
  if (state.tempRoot && existsSync(state.tempRoot) && !state.keepOut) {
    try {
      rmSync(state.tempRoot, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      fail(
        `could not remove the temporary folder: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    log(`${signal} received; cleaning up`);
    cleanup();
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return 0;
  }
  state.keepOut = args.keep;

  const resolved = git(["rev-parse", "--verify", `${args.base}^{commit}`], {
    stdio: "ignore",
  });
  if (resolved.status !== 0) {
    fail(`cannot resolve --base ${args.base}`);
    return 1;
  }

  state.tempRoot = mkdtempSync(join(tmpdir(), "life-launcher-style-compare-"));
  state.worktreeDir = join(state.tempRoot, "worktree");
  const outBase = join(state.tempRoot, "out", "base");
  const outHead = join(state.tempRoot, "out", "head");
  mkdirSync(outBase, { recursive: true });
  mkdirSync(outHead, { recursive: true });
  log(`temporary folder: ${state.tempRoot}`);

  log(`checking out ${args.base} into the temporary worktree`);
  const added = git(["worktree", "add", "--detach", state.worktreeDir, args.base]);
  if (added.status !== 0) {
    fail(`git worktree add failed for ${args.base}`);
    return 1;
  }

  state.nodeModulesLink = join(state.worktreeDir, "node_modules");
  log("linking node_modules into the worktree (junction)");
  symlinkSync(join(repoRoot, "node_modules"), state.nodeModulesLink, "junction");

  log("copying the snapshot spec and its support files into the worktree");
  cpSync(join(repoRoot, SPEC_RELATIVE), join(state.worktreeDir, SPEC_RELATIVE), { force: true });
  cpSync(join(repoRoot, SUPPORT_RELATIVE), join(state.worktreeDir, SUPPORT_RELATIVE), {
    recursive: true,
    force: true,
  });

  const specArgs = [
    join("scripts", "run-playwright.mjs"),
    SPEC_RELATIVE,
    "--project=manual",
    "--grep",
    args.grep,
  ];

  log("taking the head snapshots (this working tree)");
  const headStarted = performance.now();
  const headCode = await runNode(specArgs, {
    cwd: repoRoot,
    env: { STYLE_SNAPSHOT_DIR: outHead },
  });
  const headSeconds = (performance.now() - headStarted) / 1000;
  log(`head run finished in ${headSeconds.toFixed(1)}s (exit ${headCode})`);
  if (headCode !== 0) {
    state.keepOut = true;
    fail(`the head snapshot run failed; snapshots kept in ${state.tempRoot}`);
    return 1;
  }

  log(`taking the base snapshots (${args.base})`);
  const baseStarted = performance.now();
  const baseCode = await runNode(specArgs, {
    cwd: state.worktreeDir,
    env: { STYLE_SNAPSHOT_DIR: outBase },
  });
  const baseSeconds = (performance.now() - baseStarted) / 1000;
  log(`base run finished in ${baseSeconds.toFixed(1)}s (exit ${baseCode})`);
  if (baseCode !== 0) {
    state.keepOut = true;
    fail(`the base snapshot run failed; snapshots kept in ${state.tempRoot}`);
    return 1;
  }

  const result = compareSnapshotDirs(outBase, outHead);
  console.log(formatDiffReport(result));
  if (result.totalDiffs > 0) {
    state.keepOut = true;
    fail(`snapshots kept in ${state.tempRoot}`);
    return 1;
  }
  log("no differences");
  return 0;
}

let exitCode = 1;
try {
  exitCode = await main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
  exitCode = 1;
} finally {
  cleanup();
}
process.exitCode = exitCode;
