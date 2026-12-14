// V170 S0-1: before/after computed-style comparison.
//
//   npm run style:compare -- --base <ref> [--grep <pattern>] [--keep]
//   npm run render:compare -- --base <ref>      (= --kind render)
//   npm run render:report                       (= --kind render --report: this tree only)
//
// --kind style (default) takes computed-style snapshots (style-snapshot.spec.ts, @style) and fails
// on any difference. --kind render takes render counts (render-report.spec.ts, @render) and fails
// when head renders more than base in any operation × component.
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
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compareSnapshotDirs, formatDiffReport } from "./style-snapshot-diff.mjs";
import {
  compareRenderReports,
  formatRenderComparison,
  formatRenderReport,
  readRenderReportDir,
} from "./render-report-diff.mjs";

const repoRoot = resolve(import.meta.dirname, "..");
// Forward slashes: the Playwright CLI compares its positional arguments as regular expressions,
// and a backslash path on Windows is not a literal separator there.
const KINDS = {
  style: {
    spec: "tests/e2e/manual/style-snapshot.spec.ts",
    grep: "@style",
    outputEnv: "STYLE_SNAPSHOT_DIR",
    label: "snapshots",
  },
  render: {
    spec: "tests/e2e/manual/render-report.spec.ts",
    grep: "@render",
    outputEnv: "RENDER_REPORT_DIR",
    label: "render counts",
  },
};
const SUPPORT_RELATIVE = "tests/e2e/support";

function log(message) {
  console.log(`[style-compare] ${message}`);
}

function fail(message) {
  console.error(`[style-compare] ${message}`);
}

function usage() {
  return `usage: npm run style:compare -- --base <ref> [--kind style|render] [--grep <pattern>] [--keep]
       npm run render:report

  --base <ref>    commit / branch / tag to compare the working tree against (required unless --report)
  --kind <kind>   style (default): computed-style snapshots; render: render counts
  --report        render only: take this working tree's counts and print them, no comparison
  --grep <text>   Playwright grep for the scenes (default: @style, or @render with --kind render)
  --keep          keep the temporary output folders after the run and print their path`;
}

function parseArgs(argv) {
  const args = { base: null, kind: "style", grep: null, keep: false, report: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--base") {
      args.base = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === "--grep") {
      args.grep = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === "--kind") {
      args.kind = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === "--report") {
      args.report = true;
    } else if (arg === "--keep") {
      args.keep = true;
    } else if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (args.help) return args;
  if (!KINDS[args.kind]) throw new Error(`--kind must be style or render\n${usage()}`);
  if (args.report && args.kind !== "render") throw new Error("--report is for --kind render");
  if (!args.base && !args.report) throw new Error(`--base <ref> is required\n${usage()}`);
  args.grep = args.grep ?? KINDS[args.kind].grep;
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
    // v2.0.1 R3 (敵対的レビュー M-36): removed without a shell (a path is never read by cmd), and
    // never recursively: rmdirSync takes away the link itself or an empty folder, nothing inside.
    try {
      rmdirSync(link);
    } catch {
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
  const kind = KINDS[args.kind];
  const specArgs = [
    join("scripts", "run-playwright.mjs"),
    kind.spec,
    "--project=manual",
    "--grep",
    args.grep,
  ];

  if (args.report) {
    state.tempRoot = mkdtempSync(join(tmpdir(), "life-launcher-style-compare-"));
    const outHead = join(state.tempRoot, "out", "head");
    mkdirSync(outHead, { recursive: true });
    log(`taking the ${kind.label} of this working tree`);
    const code = await runNode(specArgs, { cwd: repoRoot, env: { [kind.outputEnv]: outHead } });
    if (code !== 0) {
      state.keepOut = true;
      fail(`the run failed; output kept in ${state.tempRoot}`);
      return 1;
    }
    console.log(formatRenderReport(readRenderReportDir(outHead)));
    return 0;
  }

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

  log("copying the spec and its support files into the worktree");
  cpSync(join(repoRoot, kind.spec), join(state.worktreeDir, kind.spec), { force: true });
  cpSync(join(repoRoot, SUPPORT_RELATIVE), join(state.worktreeDir, SUPPORT_RELATIVE), {
    recursive: true,
    force: true,
  });

  log(`taking the head ${kind.label} (this working tree)`);
  const headStarted = performance.now();
  const headCode = await runNode(specArgs, {
    cwd: repoRoot,
    env: { [kind.outputEnv]: outHead },
  });
  const headSeconds = (performance.now() - headStarted) / 1000;
  log(`head run finished in ${headSeconds.toFixed(1)}s (exit ${headCode})`);
  if (headCode !== 0) {
    state.keepOut = true;
    fail(`the head snapshot run failed; snapshots kept in ${state.tempRoot}`);
    return 1;
  }

  log(`taking the base ${kind.label} (${args.base})`);
  const baseStarted = performance.now();
  const baseCode = await runNode(specArgs, {
    cwd: state.worktreeDir,
    env: { [kind.outputEnv]: outBase },
  });
  const baseSeconds = (performance.now() - baseStarted) / 1000;
  log(`base run finished in ${baseSeconds.toFixed(1)}s (exit ${baseCode})`);
  if (baseCode !== 0) {
    state.keepOut = true;
    fail(`the base snapshot run failed; snapshots kept in ${state.tempRoot}`);
    return 1;
  }

  if (args.kind === "render") {
    const result = compareRenderReports(readRenderReportDir(outBase), readRenderReportDir(outHead));
    console.log(formatRenderComparison(result));
    if (result.increased > 0) {
      state.keepOut = true;
      fail(
        `head renders more than base in ${result.increased} place(s); kept in ${state.tempRoot}`,
      );
      return 1;
    }
    log("no component renders more than on the base side");
    return 0;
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
