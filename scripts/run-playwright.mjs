#!/usr/bin/env node
// V165 PR 3 (§3-2): one launcher for every Playwright entry. It builds into a run-specific
// directory, starts a static server on an ephemeral port (listen(0)), and only then starts
// `playwright test` with QA_BASE_URL / QA_OUTPUT_DIR in the environment.
//
// Why not `webServer` in playwright.config.ts: @playwright/test is pinned to 1.55.1, and
// `webServer.wait` (reading a dynamic port from the child's output) arrived in 1.57.
//
// Cleanup rule: the run-specific build directory is removed, the run-specific result directory is
// never removed, so a failed run keeps its screenshots and diffs.

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { extname, join, normalize, resolve, sep } from "node:path";

const repoRoot = resolve(import.meta.dirname, "..");
const playwrightArgs = process.argv.slice(2);
const runId = `${Date.now()}-${process.pid}-${randomUUID().slice(0, 8)}`;
const buildDir = join(repoRoot, "dist-qa", runId);
const outputDir = join(repoRoot, "dist", "visual-qa", runId);

function log(message) {
  console.log(`[playwright-launcher] ${message}`);
}

function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: "inherit", ...options });
    runningChild = child;
    child.on("error", (error) => {
      runningChild = null;
      reject(error);
    });
    child.on("exit", (code, signal) => {
      runningChild = null;
      resolvePromise({ code: code ?? 1, signal });
    });
  });
}

async function build() {
  const viteBin = join(repoRoot, "node_modules", "vite", "bin", "vite.js");
  log(`building into dist-qa/${runId}`);
  const result = await run(process.execPath, [
    viteBin,
    "build",
    "--outDir",
    join("dist-qa", runId),
    "--emptyOutDir",
    "--logLevel",
    "warn",
  ]);
  if (result.code !== 0) throw new Error(`vite build failed with code ${result.code}`);
}

const CONTENT_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

const APP_CSP = JSON.parse(readFileSync(join(repoRoot, "src-tauri", "tauri.conf.json"), "utf8"))
  .app.security.csp;

async function startServer() {
  // Tauri hashes embedded scripts at build time. Allow only the exact startup
  // script on the entry page, keeping other inline scripts blocked in QA.
  const entry = join(buildDir, "index.html");
  const startup = readFileSync(entry, "utf8").match(/<script id="launch-start">([\s\S]*?)<\/script>/)?.[1];
  const entryCsp = startup
    ? APP_CSP + "; script-src 'self' 'sha256-" +
      createHash("sha256").update(startup.replace(/\r\n?/g, "\n")).digest("base64") + "'"
    : APP_CSP;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    let filePath = normalize(join(buildDir, pathname));
    if (filePath !== buildDir && !filePath.startsWith(buildDir + sep)) {
      response.writeHead(403).end();
      return;
    }
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      // Single page app: every unknown path serves the shell.
      filePath = join(buildDir, "index.html");
    }
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-type": CONTENT_TYPES[extname(filePath)] ?? "application/octet-stream",
      // v1.8.0 E4 (敵対的レビュー M-1): the same CSP as the app, so a test sees what it refuses.
      "content-security-policy": filePath === entry ? entryCsp : APP_CSP,
    });
    createReadStream(filePath).pipe(response);
  });
  await new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolvePromise);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no server address");
  return { server, port: address.port };
}

let cleanupDone = false;
let runningServer = null;
let runningChild = null;

async function cleanup() {
  if (cleanupDone) return;
  cleanupDone = true;
  if (runningServer) {
    // Chromium keeps connections alive; close them before touching the files on Windows.
    runningServer.closeAllConnections?.();
    await new Promise((resolvePromise) => runningServer.close(() => resolvePromise()));
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      // Only the run-specific build directory. The result directory stays for investigation.
      rmSync(buildDir, { recursive: true, force: true });
      break;
    } catch (error) {
      if (attempt === 4) {
        log(
          `could not remove dist-qa/${runId}: ${
            error instanceof Error ? error.message : error
          } (the result directory is still kept)`,
        );
        break;
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
    }
  }
  log(`results kept in dist/visual-qa/${runId}`);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    log(`${signal} received; stopping the server`);
    // V165 PR 3 E2: forward the signal to the running Playwright child first, so it can stop the
    // browsers it owns before this process removes the build directory.
    if (runningChild && runningChild.exitCode === null) {
      try {
        runningChild.kill(signal);
      } catch (error) {
        log(
          `could not forward ${signal}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
    void cleanup().then(() => process.exit(signal === "SIGINT" ? 130 : 143));
  });
}

try {
  await build();
  const { server, port } = await startServer();
  runningServer = server;
  const baseUrl = `http://127.0.0.1:${port}`;
  log(`serving ${baseUrl}`);
  const playwrightCli = join(repoRoot, "node_modules", "@playwright", "test", "cli.js");
  const result = await run(process.execPath, [playwrightCli, "test", ...playwrightArgs], {
    env: { ...process.env, QA_BASE_URL: baseUrl, QA_OUTPUT_DIR: outputDir },
  });
  process.exitCode = result.code;
} catch (error) {
  console.error(`[playwright-launcher] ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  await cleanup();
}
