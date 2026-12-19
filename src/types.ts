import { z } from "zod";

// v1.8.0 E4: Zod compiles its parsers with `new Function`, which the app's Content-Security-Policy
// refuses (there is no 'unsafe-eval'); the schema still validates, but the browser logs an error on
// every page. Jitless keeps everything in plain JavaScript.
z.config({ jitless: true });
import {
  EXECUTION_TRIGGER_MAX_CHARS,
  OVERLAY_PAGE_NAME_MAX_CHARS,
  WEEKLY_FOCUS_LIMIT,
} from "./constants";

export const ActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("open_app"),
    payload: z.object({ path: z.string(), args: z.array(z.string()).optional() }),
  }),
  z.object({
    type: z.literal("open_url"),
    payload: z.object({ url: z.string() }),
  }),
  z.object({
    type: z.literal("open_folder"),
    payload: z.object({ path: z.string() }),
  }),
  z.object({
    type: z.literal("open_file"),
    payload: z.object({ path: z.string() }),
  }),
  z.object({
    type: z.literal("run_script"),
    payload: z.object({ path: z.string(), args: z.array(z.string()).optional() }),
  }),
  z.object({
    type: z.literal("open_shell_special"),
    payload: z.object({ item: z.literal("recycle_bin") }),
  }),
]);

export const ProjectColorIdSchema = z.enum([
  "amber",
  "blue",
  "green",
  "violet",
  "rose",
  "cyan",
  "orange",
  "slate",
  "lime",
  "magenta",
  "sand",
  "coral",
]);

/** V165 PR 4a.4: a custom dictionary page can carry one of the twelve project colors. */
export const OverlayPageSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(OVERLAY_PAGE_NAME_MAX_CHARS),
  colorId: ProjectColorIdSchema.optional().nullable(),
});

/** V165 PR 4a.5: the two fixed dictionary tabs can carry a color as well. */
export const OverlayFixedPageColorsSchema = z.object({
  all: ProjectColorIdSchema.optional().nullable(),
  unclassified: ProjectColorIdSchema.optional().nullable(),
});

export const DictionaryOrderSchema = z
  .array(z.string().min(1))
  .refine((ids) => new Set(ids).size === ids.length, "辞書の表示順に重複IDは指定できません");

export const ButtonSchema = z.object({
  id: z.string(),
  label: z.string(),
  icon: z.string().optional().nullable(),
  iconSource: z.string().optional().nullable(),
  group: z.string().optional().nullable(),
  showInSidebar: z.boolean().default(true),
  showInOverlay: z.boolean().default(true),
  overlayPageId: z.string().optional().nullable(),
  aliases: z.array(z.string()).default([]),
  description: z.string().optional().nullable(),
  actions: z.array(ActionSchema),
});

const InstructionPathSchema = z
  .string()
  .trim()
  .min(3)
  .regex(/^[A-Za-z]:[\\/]/, "手順書パスはローカルドライブの絶対パスが必要です");

/** v1.6.6: 5 → 10, v1.7.0 X4: 10 → 50 (利用者 2026-12-10). The same number as INSTRUCTION_FOLDER_LIMIT in models/instructions.rs. */
export const INSTRUCTION_FOLDER_LIMIT = 50;

const InstructionFolderListSchema = z
  .array(InstructionPathSchema)
  .max(INSTRUCTION_FOLDER_LIMIT)
  .superRefine((folders, context) => {
    const seen = new Set<string>();
    folders.forEach((folder, index) => {
      const key = folder.replace(/\//g, "\\").replace(/\\+$/, "").toLocaleLowerCase();
      if (seen.has(key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "同じ手順書フォルダは重複して登録できません",
          path: [index],
        });
      }
      seen.add(key);
    });
  });

const InstructionFolderIdentitySchema = z.object({
  path: InstructionPathSchema,
  // Current configs use FILE_ID_INFO (16 hex digits + 32 hex digits), while existing
  // configs retain the legacy BY_HANDLE_FILE_INFORMATION representation.
  identity: z.string().regex(/^(?:[0-9A-F]{8}:[0-9A-F]{16}|[0-9A-F]{16}:[0-9A-F]{32})$/),
});

const NextStepExecutionSchema = z.object({
  buttonIds: z.array(z.string()).default([]),
  expandTimerOnStart: z.boolean().optional(),
  defaultTimerMinutes: z.number().int().min(1).max(240).optional(),
  shortTimerMinutes: z.number().int().min(1).max(240).optional(),
  startNoteTemplate: z.string().optional(),
  instructionPath: InstructionPathSchema.optional(),
  instructionOpenOnStart: z.boolean().optional(),
});

export const NextStepSchema = NextStepExecutionSchema.extend({
  text: z.string(),
  generationId: z.string().min(1).optional(),
  sourceWishlistId: z.string().min(1).optional(),
  trigger: z.string().max(EXECUTION_TRIGGER_MAX_CHARS).optional(),
  updatedAt: z.string().datetime({ offset: true }).optional(),
  reviewedAt: z.string().datetime({ offset: true }).optional(),
  resumeNote: z.string().optional(),
});

export const PROJECT_ICON_IDS = [
  "code", "terminal", "pen", "book", "music", "brush", "caseWork", "folder", "box", "camera", "mountain", "coffee", "home", "heart", "plant", "cup", "spark", "sun"
] as const;

export const ProjectIconIdSchema = z.enum(PROJECT_ICON_IDS);
export type ProjectIconId = z.infer<typeof ProjectIconIdSchema>;

export const ProjectSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    northStar: z.string().max(60).optional(),
    weeklyFocus: z.boolean().optional(),
    colorId: ProjectColorIdSchema.optional(),
    iconId: ProjectIconIdSchema.optional(),
    nextStep: NextStepSchema.optional(),
    legacyNextStepSettings: NextStepExecutionSchema.optional(),
  })
  .superRefine((project, context) => {
    if (project.nextStep && project.legacyNextStepSettings) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "nextStep and legacyNextStepSettings are mutually exclusive",
      });
    }
  });

export const TodayItemSchema = z.object({
  text: z.string(),
  done: z.boolean(),
  sourceKey: z.string().min(1).optional(),
  sourceGenerationId: z.string().min(1).optional(),
  trigger: z.string().max(EXECUTION_TRIGGER_MAX_CHARS).optional(),
  projectId: z.string().optional(),
  buttonIds: z.array(z.string().min(1)).optional(),
  expandTimerOnStart: z.boolean().optional(),
  instructionPath: InstructionPathSchema.optional(),
  instructionOpenOnStart: z.boolean().optional(),
  defaultTimerMinutes: z.number().int().min(1).max(240).optional(),
  shortTimerMinutes: z.number().int().min(1).max(240).optional(),
});

export const TodayVictorySchema = z
  .object({
    text: z.string(),
    done: z.boolean(),
  })
  .default({ text: "", done: false });

export const InboxItemSchema = z.object({
  id: z.string().min(1).optional(),
  text: z.string(),
  projectId: z.string().min(1).optional(),
  buttonIds: z.array(z.string().min(1)).optional(),
  instructionPath: InstructionPathSchema.optional(),
  instructionOpenOnStart: z.boolean().optional(),
});

export const SourceCompletionSchema = z.object({
  id: z.string().min(1),
  sourceType: z.enum(["nextStep", "wishlist"]),
  sourceIdentity: z.string().min(1),
  textSnapshot: z.string().min(1),
  projectId: z.string().min(1).optional(),
  projectNameSnapshot: z.string().min(1).optional(),
  completedAt: z.string().datetime({ offset: true }),
});

// V170 X2: the victory conditions achieved on each day (one per day); the suggestions read it.
export const VictoryHistoryEntrySchema = z.object({
  text: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const MiniWindowPositionSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
});

export const SettingsSchema = z.object({
  alwaysOnTop: z.boolean(),
  focusHotkey: z.string().nullable(),
  launcherHotkey: z.string().nullable().default("Ctrl+K"),
  miniHotkey: z.string().nullable().default(null),
  autoStart: z.boolean().default(false),
  defaultTimerMinutes: z.number().int().min(1).max(240),
  shortTimerMinutes: z.number().int().min(1).max(240).default(5),
  /** V163-B4: minutes 「続ける」 adds when a timer reaches its planned time (unset = 15). */
  extendTimerMinutes: z.number().int().min(1).max(240).optional(),
  dayStartHour: z.number().int().min(0).max(23).default(4),
  backupFolder: z.string().nullable().default(null),
  backupKeep: z.number().int().min(1).default(30),
  miniMode: z.boolean().default(true),
  miniWindowPosition: MiniWindowPositionSchema.nullable().default(null),
  restartShortFirst: z.boolean().optional(),
  mainDisplaySize: z.enum(["standard", "large", "xlarge"]).optional(),
  instructionFolders: InstructionFolderListSchema.default([]),
  instructionFolderIdentities: z
    .array(InstructionFolderIdentitySchema)
    .max(INSTRUCTION_FOLDER_LIMIT)
    .optional(),
  // v1.8.0 F5: Ctrl+Alt+T unless set; a cleared key is saved as null and stays cleared.
  instructionHotkey: z.string().trim().min(1).nullable().default("Ctrl+Alt+T"),
  /** P10-11 (§8.2): when the first-run guide was finished (or any ordinary save happened). */
  firstRunDoneAt: z.string().datetime({ offset: true }).optional(),
});

export const AppConfigSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.literal(3),
    groups: z.array(z.string()).default([]),
    overlayPages: z.array(OverlayPageSchema).optional(),
    overlayFixedPageColors: OverlayFixedPageColorsSchema.optional(),
    dictionaryOrder: DictionaryOrderSchema.optional(),
    buttons: z.array(ButtonSchema),
    projects: z.array(ProjectSchema),
    today: z.object({
      date: z.string(),
      victory: TodayVictorySchema,
      items: z.array(TodayItemSchema),
      candidateExcludedSourceKeys: z.array(z.string()).default([]),
      selectionMutationTokens: z.record(z.string(), z.string()).default({}),
    }),
    inbox: z.array(InboxItemSchema),
    sourceCompletions: z.array(SourceCompletionSchema).default([]),
    victoryHistory: z.array(VictoryHistoryEntrySchema).default([]),
    // v1.8.0 D6: written by the app — the identity of each path the buttons open (path → id), so
    // a renamed or moved folder, file or app is found again (src/launchTargets.ts).
    launchTargetIds: z.record(z.string(), z.string()).optional(),
    settings: SettingsSchema,
  })
  .superRefine((config, context) => {
    if (
      config.projects.filter((project) => project.weeklyFocus === true).length > WEEKLY_FOCUS_LIMIT
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `今週の重点は最大${WEEKLY_FOCUS_LIMIT}件です`,
        path: ["projects"],
      });
    }
  });

export type LauncherAction = z.infer<typeof ActionSchema>;
export type OverlayPage = z.infer<typeof OverlayPageSchema>;
export type LauncherButton = z.infer<typeof ButtonSchema>;
export type ProjectColorId = z.infer<typeof ProjectColorIdSchema>;
export type LauncherProject = z.infer<typeof ProjectSchema>;
export type LauncherNextStep = z.infer<typeof NextStepSchema>;
export type TodayItem = z.infer<typeof TodayItemSchema>;
export type TodayVictory = z.infer<typeof TodayVictorySchema>;
export type UndoTodaySelectionInput = {
  operationId: string;
  dayKey: string;
  sourceKey: string;
  item: TodayItem | null;
  previousSourceKey: string | null;
  nextSourceKey: string | null;
  sourceSnapshot: unknown | null;
  restoreExclusion: boolean;
};
export type InboxItem = z.infer<typeof InboxItemSchema>;
export type SourceCompletion = z.infer<typeof SourceCompletionSchema>;
export type VictoryHistoryEntry = z.infer<typeof VictoryHistoryEntrySchema>;
export type MiniWindowPosition = z.infer<typeof MiniWindowPositionSchema>;
export type AppConfig = z.infer<typeof AppConfigSchema>;

export type LoadConfigResponse = {
  config: AppConfig;
  path: string;
  backupPath: string;
  error?: string | null;
  backupError?: string | null;
  changed: boolean;
  saveBlocked: boolean;
};

export type SaveConfigResponse = {
  config: AppConfig;
  path: string;
};

export type ActionResult = {
  index: number;
  actionType: LauncherAction["type"];
  ok: boolean;
  message: string;
  /** v1.8.0 D6: the path in the config, when the action was opened where it is now instead. */
  relocatedFrom?: string;
  /** v1.8.0 D6: where it is now. */
  relocatedPath?: string;
  /** v1.8.0 D6: its identity. */
  fileId?: string;
  /**
   * v2.0.1 R1 (敵対的レビュー H-03): an app or a script was found only by a similar name, so it was
   * not run; `relocatedPath` is the file found, for the screen to ask about.
   */
  needsConfirmation?: boolean;
};

/** v1.8.0 D6: what became of one path a button opens (src-tauri/src/launch_targets.rs). */
export type LaunchTarget = {
  path: string;
  fileId?: string | null;
  relocatedPath?: string | null;
  /** v2.0.1 R1 (H-03): found again only by a similar name, not by its identity. */
  guessed?: boolean;
};

export type DropResolveInput =
  | {
      kind: "path";
      value: string;
    }
  | {
      kind: "url";
      value: string;
      suggestedLabel?: string | null;
    };

export type DropButtonDraft = {
  label: string;
  group?: string | null;
  iconSource?: string | null;
  action: LauncherAction;
  source: string;
};

export type InstructionRoot = {
  name: string;
  path: string;
  available: boolean;
  error?: string;
  readOnly?: boolean;
};

export type InstructionEntry = {
  name: string;
  path: string;
  kind: "file" | "folder";
  extension?: string | null;
  size?: number | null;
  modifiedAt?: number | null;
  readOnly: boolean;
};

export type InstructionDocument = {
  name: string;
  path: string;
  content: string;
  assetBaseUrl: string;
  size: number;
  modifiedAt: number;
  extension?: string;
  readOnly: boolean;
  /** MHTML is decoded from raw bytes on the webview side; it has no editable text content. */
  mhtmlBytes?: ArrayBuffer;
  /** v1.8.0 C1: a clip collection is read from its clips.json; it has no text content. */
  clipCollection?: ClipCollection;
};

/** v1.8.0 C1: a clip collection (`名前.clips`) as the viewer shows it. modifiedAt is clips.json's. */
export type ClipCollection = {
  name: string;
  path: string;
  version: number;
  autoImport: boolean;
  items: ClipItem[];
  /** v1.8.0 C2: the saved images and videos together, from clips.json. */
  mediaBytes: number;
  modifiedAt: number;
};

/** v1.8.0 C2: one clip. The same shape is in src-tauri/src/commands/instructions/clips/model.rs. */
export type ClipItem = {
  id: string;
  kind: "post" | "article" | "link";
  url: string;
  savedAt: string;
  favorite: boolean;
  post?: ClipPost;
  article?: ClipArticle;
  failure?: string;
};

export type ClipPost = {
  id: string;
  createdAt: string;
  author: { name: string; screenName: string; verified: boolean; avatar?: ClipMedia };
  segments: ClipSegment[];
  translation?: string;
  truncated: boolean;
  media: ClipMedia[];
  metrics: { likes?: number; replies?: number; reposts?: number };
  quoted?: ClipPost;
  replyTo?: { id: string; screenName: string };
  poll?: { options: Array<{ label: string; votes: number }>; endsAt?: string; closed: boolean };
  card?: { url: string; title: string; description: string; domain: string; image?: ClipMedia };
  xArticle?: ClipXArticle;
};

/** v1.8.1 X1: an X article. `body` is its whole text, brought by the bookmark (else empty). */
export type ClipArticleTranslation = { title: string; text: string };

export type ClipXArticle = {
  translation?: ClipArticleTranslation;
  url: string;
  title: string;
  preview: string;
  cover?: ClipMedia;
  body?: ClipXArticleBlock[];
  bodySavedAt?: string;
};

/** v1.8.1 X1: what the bookmark copied from an X article's page (checked again in Rust). */
export type XArticleDraft = {
  url: string;
  title: string;
  postUrl?: string;
  blocks: Array<{ kind: string; text: string; src?: string }>;
};

/** v1.8.1 X2: what the bookmark copied from a post's page (checked again in Rust). */
export type XPostDraft = {
  url: string;
  segments: Array<{ kind: string; text: string; url?: string }>;
};

/** v1.8.1 X1: a kind this build does not know is drawn as a paragraph. */
export type ClipXArticleBlock = {
  kind: string;
  text?: string;
  image?: ClipMedia;
};

export type ClipSegment = {
  kind: "text" | "link" | "hashtag" | "mention";
  text: string;
  url?: string;
};

export type ClipMedia = {
  kind: "photo" | "video" | "gif";
  file?: string;
  poster?: string;
  width: number;
  height: number;
  bytes: number;
  remoteUrl: string;
  remoteBytes?: number;
  /** v1.8.0 C3: where a video's first frame came from. */
  posterUrl?: string;
  alt?: string;
  durationMs?: number;
};

export type ClipArticle = {
  title: string;
  site: string;
  publishedAt?: string;
  excerpt: string;
  image?: ClipMedia;
  paragraphs: string[];
};

/** v1.8.0 C3: what one import did. */
export type ClipImportResult = {
  /** v1.8.1 X1: `notFound` = no clip of that X article (save_clip_x_article only). */
  status: "added" | "updated" | "duplicate" | "failed" | "cancelled" | "unsupported" | "notFound";
  id?: string;
  message?: string;
  /** The post's videos were over 100MB together and were not saved (their size). */
  skippedVideoBytes?: number;
  collection: ClipCollection;
};

/** v1.8.0 C4: a web page Rust read for an article (its bytes in Base64). */
export type ClipPageResult = {
  status: "fetched" | "duplicate" | "failed" | "cancelled" | "unsupported";
  id?: string;
  message?: string;
  page?: { url: string; contentType: string; charset?: string; html: string };
  collection: ClipCollection;
};

/** v1.8.0 C4: what the viewer read from an article page (Rust checks and limits it). */
export type ClipArticleDraft = {
  title: string;
  site: string;
  publishedAt?: string;
  excerpt: string;
  paragraphs: string[];
  imageUrl?: string;
};

/** v1.8.0 C2: the changes the viewer asks Rust to make to clips.json. */
export type ClipEdit =
  | { type: "articleTranslation"; id: string; url: string; bodySavedAt: string | null; expected: ClipArticleTranslation | null; value: ClipArticleTranslation | null }
  | { type: "translation"; id: string; expected: string | null; value: string | null }
  | { type: "favorite"; id: string; value: boolean }
  | { type: "move"; id: string; toIndex: number }
  | { type: "remove"; id: string }
  | { type: "autoImport"; value: boolean }
  /** v1.8.0 C6: the saved videos of a clip go to the recycle bin; their first frames stay. */
  | { type: "dropVideo"; id: string };

/** v1.8.0 C6: 「AI に渡す形でコピー」: the PDFs made, and whether they are on the clipboard. */
export type ClipPdfResult = {
  files: string[];
  /** v1.8.0 G2: the videos handed over with the PDFs (only when asked), and their size. */
  videos?: string[];
  videoBytes?: number;
  onClipboard: boolean;
  message?: string;
};

export type InstructionFileInfo = {
  name: string;
  path: string;
  modifiedAt: number;
  size: number;
  readOnly: boolean;
};

export type InstructionWriteResult = {
  path: string;
  modifiedAt: number;
  size: number;
};

/** V160-B1: what the Rust side sees in a ZIP's central directory. */
export type InstructionBookOpenResult = {
  pageCount: number;
  truncated: boolean;
  skippedCount: number;
};

/** V160-B1: the remembered state of one book (stored in instruction-books.json). */
export type InstructionBookState = {
  direction: "rtl" | "ltr";
  spread: boolean;
  coverSingle: boolean;
  lastPage: number;
  zoomPercent?: number;
  updatedAt?: string;
};

export type InstructionPathChange = {
  oldPath: string;
  newPath: string;
};

export type InstructionRecycleResult = {
  path: string;
};

export type InstructionFolderSummary = {
  instructionCount: number;
  folderCount: number;
};

export type InstructionReferenceUpdateResult = {
  projectNames: string[];
  changed: boolean;
};

export type SessionLogInput = {
  projectId?: string | null;
  label: string;
  startedAt: string;
  minutes: number;
  note: string;
};

export type ManualSessionInput = {
  projectId?: string | null;
  label: string;
  date: string;
  startedAt: string;
  minutes: number;
  note: string;
};

export type SessionTotalResponse = {
  date: string;
  totalMinutes: number;
  path: string;
};

export type TodayNotesResponse = {
  date: string;
  items: string[];
  path: string;
};

export type TodayNotesInput = {
  items: string[];
};

export type ProjectSessionTotal = {
  projectId?: string | null;
  label: string;
  activeDays: number;
  totalMinutes: number;
};

export type RecentSessionEntry = {
  rowKey: string;
  id?: string | null;
  date: string;
  projectId?: string | null;
  label: string;
  startedAt: string;
  minutes: number;
  note: string;
};

export type SessionSummaryResponse = {
  date: string;
  todayMinutes: number;
  weekMinutes: number;
  activeDays: number;
  projects: ProjectSessionTotal[];
  allTimeProjects: ProjectSessionTotal[];
  recentSessions: RecentSessionEntry[];
  path: string;
};

export type WeeklyReviewProjectSummary = {
  projectId?: string | null;
  label: string;
  sessionCount: number;
  totalMinutes: number;
};

export type WeeklyReviewResponse = {
  weekKey: string;
  previousWeekStart: string;
  previousWeekEnd: string;
  totalMinutes: number;
  activeDays: number;
  projects: WeeklyReviewProjectSummary[];
};

export type NextStepFreshnessResponse = {
  staleProjectIds: string[];
};

export type DoNowCandidate = {
  projectId: string;
  reason: "today3" | "noToday" | "oldestSession" | "manualOrder" | string;
  restartEligible: boolean;
};

export type DoNowResponse = {
  date: string;
  totalMinutes: number;
  warning?: string | null;
  candidates: DoNowCandidate[];
};

export type SessionEntriesFilter = {
  query?: string | null;
  projectId?: string | null;
  dateScope?: "today" | "week" | "all" | string | null;
};

export type SessionEntryRow = {
  rowKey: string;
  id?: string | null;
  date: string;
  projectId?: string | null;
  label: string;
  startedAt: string;
  minutes: number;
  note: string;
  manual: boolean;
};

export type SessionEntriesResponse = {
  date: string;
  entries: SessionEntryRow[];
  path: string;
  warning?: string | null;
};

export type UpdateSessionEntryInput = {
  rowKey: string;
  date: string;
  projectId?: string | null;
  label: string;
  startedAt: string;
  minutes: number;
  note: string;
};

export type DeleteSessionEntryInput = {
  rowKey: string;
};

export type SoftwareResetStorageSnapshot = Record<string, string | null>;

export type SoftwareResetInput = {
  localStorageSnapshot: SoftwareResetStorageSnapshot;
  localStorageCleared: true;
};

export type SoftwareResetBackupResponse = {
  path: string;
};

export type SoftwareResetResponse = {
  restartRequested: boolean;
};

export type NotesHistoryEntry = {
  date: string;
  items: string[];
};

export type NotesHistoryResponse = {
  entries: NotesHistoryEntry[];
  path: string;
};

export type NotesForDateInput = {
  date: string;
  items: string[];
};

export type ImportRejectedItem = {
  path: string;
  reason: string;
};

export type ImportPreviewProject = {
  /** V163-B6: `p{i}`; send it back in `excluded` to leave the whole project out. */
  key: string;
  name: string;
  color: string | null;
  icon?: ProjectIconId | null;
  goal: string | null;
  nextStep: string | null;
};

export type ImportPreviewExistingProject = {
  key: string;
  name: string;
  fillColor: string | null;
  fillGoal: string | null;
  nextStepAction: "insert" | "wishlist";
  nextStepReason: string | null;
  nextStepText: string | null;
};

export type ImportPreviewNextStep = {
  /** `p{i}.step` */
  key: string;
  projectKey: string;
  project: string;
  text: string;
  action: "insert" | "wishlist";
  reason: string | null;
  /** The values written in the answer; null when it gave none. */
  minutes: number | null;
  shortMinutes: number | null;
};

export type ImportPreviewWish = {
  /** `p{i}.w{j}`, `w{j}` (no project), or `p{i}.step` for a next step that goes to the wishlist. */
  key: string;
  projectKey: string | null;
  text: string;
  project: string | null;
};

export type ImportPreviewCounts = {
  newProjects: number;
  existingProjects: number;
  nextSteps: number;
  wishes: number;
  rejected: number;
};

export type ImportPreview = {
  newProjects: ImportPreviewProject[];
  existingProjects: ImportPreviewExistingProject[];
  nextSteps: ImportPreviewNextStep[];
  wishes: ImportPreviewWish[];
  rejected: ImportRejectedItem[];
  ignored: string[];
  merged: string[];
  skipped: string[];
  counts: ImportPreviewCounts;
};

export type ImportPreviewResponse = {
  preview: ImportPreview;
  fingerprint: string;
};

export type ImportCommitResponse = {
  config: AppConfig;
  path: string;
  importId: string;
  fingerprint: string;
  preview: ImportPreview;
};

export type ImportUndoResponse = {
  config: AppConfig;
  path: string;
};

export type MissingLaunchTargetsResponse = {
  missingButtonIds: string[];
  missingInstructionProjectIds: string[];
};
