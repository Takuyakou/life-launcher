import type { AppConfig, LauncherProject } from "./types";

export function minuteOwner(project: LauncherProject, fallback: number) {
  const step = project.nextStep;
  return {
    id: project.id,
    generation: step?.generationId,
    text: step?.text,
    individual: step?.defaultTimerMinutes !== undefined,
    minutes: step?.defaultTimerMinutes ?? fallback,
  };
}

export type MinuteOwner = ReturnType<typeof minuteOwner>;

export function matchesOwner(
  owner: MinuteOwner,
  project: LauncherProject | undefined,
  fallback: number,
) {
  return !!project && JSON.stringify(minuteOwner(project, fallback)) === JSON.stringify(owner);
}

export function updateMinutes(
  config: AppConfig,
  owner: MinuteOwner,
  minutes: number,
): AppConfig | null {
  const project = config.projects.find((p) => p.id === owner.id);
  if (!project?.nextStep || !matchesOwner(owner, project, config.settings.defaultTimerMinutes))
    return null;
  if (minutes === owner.minutes) return config;
  if (!owner.individual) {
    return { ...config, settings: { ...config.settings, defaultTimerMinutes: minutes } };
  }
  const matches = config.today.items.filter(
    (row) =>
      !row.done &&
      row.sourceKey === "project:" + project.id &&
      row.sourceGenerationId === owner.generation,
  );
  if (matches.length > 1) return null;
  const updated = { ...project, nextStep: { ...project.nextStep, defaultTimerMinutes: minutes } };
  return {
    ...config,
    projects: config.projects.map((p) => (p === project ? updated : p)),
    today: {
      ...config.today,
      items: config.today.items.map((row) =>
        row === matches[0] ? { ...row, defaultTimerMinutes: minutes } : row,
      ),
    },
  };
}
