import type {
  AppConfig,
  InboxItem,
  LauncherNextStep,
  LauncherProject,
  SourceCompletion,
} from "./types";

export type NextStepReplacementChoice = "return" | "complete";
export type NextStepRemovalChoice = "return" | "delete";

export type WishlistGroup = {
  key: string;
  projectId?: string;
  name: string;
  items: Array<{ item: InboxItem; index: number }>;
};

export function wishlistGroupKey(item: InboxItem, projectIds: ReadonlySet<string>): string {
  return item.projectId && projectIds.has(item.projectId)
    ? `project:${item.projectId}`
    : "unassigned";
}

export function groupWishlist(config: AppConfig): WishlistGroup[] {
  const projectIds = new Set(config.projects.map((project) => project.id));
  const groups = new Map<string, WishlistGroup>();
  const groupOrder: string[] = [];
  config.projects.forEach((project) => {
    groups.set(`project:${project.id}`, {
      key: `project:${project.id}`,
      projectId: project.id,
      name: project.name,
      items: [],
    });
  });
  const unassigned: WishlistGroup = { key: "unassigned", name: "未分類", items: [] };
  config.inbox.forEach((item, index) => {
    const key = wishlistGroupKey(item, projectIds);
    if (!groupOrder.includes(key)) groupOrder.push(key);
    (key === "unassigned" ? unassigned : groups.get(key))?.items.push({ item, index });
  });
  return groupOrder.flatMap((key) => {
    const group = key === "unassigned" ? unassigned : groups.get(key);
    return group?.items.length ? [group] : [];
  });
}

export function groupWishlistForDisplay(config: AppConfig): WishlistGroup[] {
  const groups = groupWishlist(config);
  return [
    ...groups.filter((group) => group.key !== "unassigned"),
    ...groups.filter((group) => group.key === "unassigned"),
  ];
}

export function reorderWishlistGroups(
  config: AppConfig,
  draggedKey: string,
  targetKey: string,
  placement: "before" | "after",
): AppConfig {
  if (draggedKey === targetKey || draggedKey === "unassigned") return config;
  const keys = groupWishlistForDisplay(config).map((group) => group.key);
  if (!keys.includes(draggedKey) || !keys.includes(targetKey)) return config;

  const effectivePlacement = targetKey === "unassigned" ? "before" : placement;
  const nextKeys = keys.filter((key) => key !== draggedKey);
  const targetIndex = nextKeys.indexOf(targetKey);
  nextKeys.splice(targetIndex + (effectivePlacement === "after" ? 1 : 0), 0, draggedKey);

  const projectIds = new Set(config.projects.map((project) => project.id));
  const itemsByGroup = new Map<string, InboxItem[]>();
  config.inbox.forEach((item) => {
    const key = wishlistGroupKey(item, projectIds);
    itemsByGroup.set(key, [...(itemsByGroup.get(key) ?? []), item]);
  });
  return {
    ...config,
    inbox: nextKeys.flatMap((key) => itemsByGroup.get(key) ?? []),
  };
}

export type NextStepExecution = Pick<LauncherNextStep, "buttonIds"> &
  Partial<
    Pick<
      LauncherNextStep,
      | "defaultTimerMinutes"
      | "shortTimerMinutes"
      | "expandTimerOnStart"
      | "startNoteTemplate"
      | "instructionPath"
      | "instructionOpenOnStart"
    >
  >;

/**
 * The execution settings a wishlist item brings when it becomes a next step: its own buttons and
 * instruction first, what it lacks from the project's earlier execution settings (only while the
 * project has no next step). `project` is undefined for an item that is not in a project yet.
 */
export function wishlistPromotionExecution(
  item: InboxItem,
  project?: LauncherProject,
): NextStepExecution {
  const legacyExecution = project?.nextStep ? undefined : project?.legacyNextStepSettings;
  const instructionPath = item.instructionPath ?? legacyExecution?.instructionPath;
  return {
    buttonIds: [...(item.buttonIds ?? legacyExecution?.buttonIds ?? [])],
    ...(legacyExecution?.defaultTimerMinutes
      ? { defaultTimerMinutes: legacyExecution.defaultTimerMinutes }
      : {}),
    ...(legacyExecution?.shortTimerMinutes
      ? { shortTimerMinutes: legacyExecution.shortTimerMinutes }
      : {}),
    ...(legacyExecution?.expandTimerOnStart ? { expandTimerOnStart: true } : {}),
    ...(legacyExecution?.startNoteTemplate
      ? { startNoteTemplate: legacyExecution.startNoteTemplate }
      : {}),
    ...(instructionPath
      ? {
          instructionPath,
          instructionOpenOnStart:
            item.instructionPath !== undefined
              ? item.instructionOpenOnStart !== false
              : legacyExecution?.instructionOpenOnStart !== false,
        }
      : {}),
  };
}

export function sameNextStepSnapshot(
  current: LauncherNextStep | undefined,
  expected: LauncherNextStep | undefined,
): boolean {
  return JSON.stringify(current) === JSON.stringify(expected);
}

export function prepareNextStepRemoval(
  config: AppConfig,
  input: {
    projectId: string;
    expectedCurrent: LauncherNextStep;
    choice: NextStepRemovalChoice;
    createId: () => string;
  },
): AppConfig {
  const project = config.projects.find((candidate) => candidate.id === input.projectId);
  if (!project?.nextStep || !sameNextStepSnapshot(project.nextStep, input.expectedCurrent)) {
    throw new Error("現在の次の一手が変更されたため、内容を確認し直してください");
  }

  const sourceAlreadyInWishlist = Boolean(
    project.nextStep.sourceWishlistId &&
      config.inbox.some((item) => item.id === project.nextStep?.sourceWishlistId),
  );

  return {
    ...config,
    projects: config.projects.map((candidate) =>
      candidate.id === project.id ? { ...candidate, nextStep: undefined } : candidate,
    ),
    inbox:
      input.choice === "return" && !sourceAlreadyInWishlist
        ? [
            ...config.inbox,
            {
              id: input.createId(),
              text: project.nextStep.text,
              projectId: project.id,
            },
          ]
        : config.inbox,
  };
}

export function prepareNextStepReplacement(
  config: AppConfig,
  input: {
    projectId: string;
    nextStep: LauncherNextStep;
    expectedCurrent: LauncherNextStep;
    choice: NextStepReplacementChoice;
    promotedWishlistId?: string;
    completedAt: string;
    createId: () => string;
  },
): AppConfig {
  const project = config.projects.find((candidate) => candidate.id === input.projectId);
  if (!project?.nextStep || !sameNextStepSnapshot(project.nextStep, input.expectedCurrent)) {
    throw new Error("現在の次の一手が変更されたため、内容を確認し直してください");
  }
  if (
    input.promotedWishlistId &&
    !config.inbox.some((item) => item.id === input.promotedWishlistId)
  ) {
    throw new Error("元のやりたいことが見つかりません");
  }

  const previousWishlistSourceId = project.nextStep.sourceWishlistId;
  const retainedInbox =
    input.choice === "complete" && previousWishlistSourceId
      ? config.inbox.filter((item) => item.id !== previousWishlistSourceId)
      : config.inbox;
  const previousSourceAlreadyInWishlist = Boolean(
    previousWishlistSourceId && retainedInbox.some((item) => item.id === previousWishlistSourceId),
  );
  const inbox =
    input.choice === "return" && !previousSourceAlreadyInWishlist
      ? [
          ...retainedInbox,
          {
            id: input.createId(),
            text: project.nextStep.text,
            projectId: project.id,
          },
        ]
      : retainedInbox;
  const completion: SourceCompletion | null =
    input.choice === "complete"
      ? {
          id: input.createId(),
          sourceType: "nextStep",
          sourceIdentity: `project:${project.id}`,
          textSnapshot: project.nextStep.text,
          projectId: project.id,
          projectNameSnapshot: project.name,
          completedAt: input.completedAt,
        }
      : null;

  return {
    ...config,
    projects: config.projects.map((candidate) =>
      candidate.id === project.id
        ? {
            ...candidate,
            nextStep: {
              ...input.nextStep,
              ...(input.promotedWishlistId
                ? { sourceWishlistId: input.promotedWishlistId }
                : {}),
            },
            legacyNextStepSettings: undefined,
          }
        : candidate,
    ),
    inbox,
    sourceCompletions: completion
      ? [...config.sourceCompletions, completion]
      : config.sourceCompletions,
  };
}

export function prepareWishlistPromotion(
  config: AppConfig,
  input: {
    wishlistId: string;
    projectId: string;
    nextStep: LauncherNextStep;
    expectedCurrent: LauncherNextStep | undefined;
    createId: () => string;
  },
): AppConfig {
  const project = config.projects.find((candidate) => candidate.id === input.projectId);
  const wishlistItem = config.inbox.find((item) => item.id === input.wishlistId);
  if (!project || !sameNextStepSnapshot(project.nextStep, input.expectedCurrent)) {
    throw new Error("現在の次の一手が変更されたため、内容を確認し直してください");
  }
  if (!wishlistItem) {
    throw new Error("元のやりたいことが見つかりません");
  }
  if (project.nextStep?.sourceWishlistId === input.wishlistId) return config;

  return {
    ...config,
    projects: config.projects.map((candidate) =>
      candidate.id === project.id
        ? {
            ...candidate,
            nextStep: { ...input.nextStep, sourceWishlistId: input.wishlistId },
            legacyNextStepSettings: undefined,
          }
        : candidate,
    ),
    inbox:
      project.nextStep?.text.trim() &&
      !(
        project.nextStep.sourceWishlistId &&
        config.inbox.some((item) => item.id === project.nextStep?.sourceWishlistId)
      )
      ? [
          ...config.inbox,
          {
            id: input.createId(),
            text: project.nextStep.text,
            projectId: project.id,
          },
        ]
      : config.inbox,
  };
}
