import type { ActionResult, AppConfig, LaunchTarget, LauncherAction } from "./types";

// v1.8.0 D6 (利用者 2026-12-11): a folder, file or app a button opens is found again after it (or a
// folder above it) was renamed or moved. Rust looks (by the identity kept in `launchTargetIds`,
// else by the name); this file writes what it found back into the config.

type PathAction = Extract<LauncherAction, { payload: { path: string } }>;

function isPathAction(action: LauncherAction): action is PathAction {
  return (
    action.type === "open_app" ||
    action.type === "open_folder" ||
    action.type === "open_file" ||
    action.type === "run_script"
  );
}

/** Every path the buttons open, once each, in order. */
export function launchTargetPaths(config: AppConfig): string[] {
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const button of config.buttons) {
    for (const action of button.actions) {
      if (!isPathAction(action)) continue;
      const path = action.payload.path;
      if (!path.trim() || seen.has(path)) continue;
      seen.add(path);
      paths.push(path);
    }
  }
  return paths;
}

/** What the launch results say moved (for the same writing back as a check). */
export function relocationsFromResults(results: ActionResult[]): LaunchTarget[] {
  return results
    .filter((result) => result.ok && result.relocatedFrom && result.relocatedPath)
    .map((result) => ({
      path: result.relocatedFrom!,
      relocatedPath: result.relocatedPath!,
      fileId: result.fileId ?? null,
    }));
}

function sameIds(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left);
  return (
    leftKeys.length === Object.keys(right).length &&
    leftKeys.every((key) => right[key] === left[key])
  );
}

export type AppliedLaunchTargets = {
  config: AppConfig;
  changed: boolean;
  /** How many paths (each once, however many buttons open it) were moved to where they are now. */
  relocated: number;
};

/**
 * Writes what Rust found into the config: a moved path is replaced in every button that opens it,
 * and `launchTargetIds` keeps one identity per path the buttons open now (an identity Rust did
 * not report is kept while its path is still used).
 */
export function applyLaunchTargets(
  config: AppConfig,
  targets: LaunchTarget[],
): AppliedLaunchTargets {
  const moves = new Map<string, string>();
  const reported = new Map<string, string>();
  for (const target of targets) {
    const now = target.relocatedPath || target.path;
    if (target.relocatedPath && target.relocatedPath !== target.path) {
      moves.set(target.path, target.relocatedPath);
    }
    if (target.fileId) reported.set(now, target.fileId);
  }

  const applied = new Set<string>();
  const buttons = config.buttons.map((button) => {
    let touched = false;
    const actions = button.actions.map((action) => {
      if (!isPathAction(action)) return action;
      const next = moves.get(action.payload.path);
      if (!next) return action;
      touched = true;
      applied.add(action.payload.path);
      return { ...action, payload: { ...action.payload, path: next } } as LauncherAction;
    });
    return touched ? { ...button, actions } : button;
  });

  const previous = config.launchTargetIds ?? {};
  const ids: Record<string, string> = {};
  const used = launchTargetPaths({ ...config, buttons });
  for (const path of used) {
    const id = reported.get(path) ?? previous[path];
    if (id) ids[path] = id;
  }

  const relocated = applied.size;
  const idsChanged = !sameIds(previous, ids);
  if (relocated === 0 && !idsChanged) return { config, changed: false, relocated: 0 };
  const next: AppConfig = { ...config, buttons };
  if (Object.keys(ids).length > 0) next.launchTargetIds = ids;
  else delete next.launchTargetIds;
  return { config: next, changed: true, relocated };
}

/** The toast after paths were found again. */
export function relocatedMessage(relocated: number): string {
  return `名前や場所が変わった ${relocated} 件を、新しい場所に直しました`;
}
