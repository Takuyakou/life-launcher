import { crc32, deflateSync } from "node:zlib";
import type {
  AppConfig,
  ClipItem,
  InstructionBookState,
  InstructionEntry,
  RecentSessionEntry,
  SessionEntriesResponse,
  SessionSummaryResponse,
  WeeklyReviewResponse,
} from "../../../src/types";

export const FIXTURE_DATE = "2026-08-13";
export const FIXTURE_NOW = "2026-08-13T09:30:00+09:00";

export type InstructionBookFixture = {
  /** PNG pages, base64-encoded (the mock builds the ZIP's page list from this). */
  pages: string[];
  truncated?: boolean;
  skippedCount?: number;
};

export type VisualQaFixture = {
  name: "public" | "phase9-full" | "phase9-picker" | "phase9-running";
  config: AppConfig;
  sessionSummary: SessionSummaryResponse;
  sessionEntries: SessionEntriesResponse;
  weeklyReview: WeeklyReviewResponse;
  todayNotes: string[];
  notesHistory: Array<{ date: string; items: string[] }>;
  todayMinutes: number;
  doNowCandidates: Array<{
    projectId: string;
    reason: "noToday" | "oldestSession" | "manualOrder";
    restartEligible: boolean;
  }>;
  staleProjectIds?: string[];
  missingLaunchTargets?: {
    missingButtonIds: string[];
    missingInstructionProjectIds: string[];
  };
  instructionDocuments?: Record<string, string>;
  /** MHTML fixtures, base64-encoded so the mock can return raw bytes. */
  instructionBytes?: Record<string, string>;
  instructionExtraEntries?: InstructionEntry[];
  /** Paths whose byte read reports the 20 MiB limit, for the UI message test. */
  instructionTooLargePaths?: string[];
  /** V160-B2: page images for instruction ZIPs (path → pages). */
  instructionBookPages?: Record<string, InstructionBookFixture>;
  /** V160-B2: the remembered state the mock returns for a book before anything is saved. */
  instructionBookState?: Record<string, InstructionBookState>;
  /** v1.8.0 C1: clip collections (path → what clips.json holds), read by read_clip_collection. */
  clipCollections?: Record<string, ClipCollectionFixture>;
  /** v1.8.0 C3: what import_clip does for a link (the item it adds, or that it fails). */
  clipImports?: Record<string, ClipImportFixture>;
  /** v1.8.0 T1: how long an import takes (the page's clock), to see the running step. */
  clipImportDelayMs?: number;
  /** v1.8.0 T1: saving an instruction whose text has this fails. */
  instructionWriteFailure?: string;
  /** v1.8.0 C4: the web pages fetch_clip_page returns (a link not here cannot be read). */
  clipPages?: Record<string, ClipPageFixture>;
  /** v1.8.0 C5: the text of files dropped on a collection (path → text). */
  linkFiles?: Record<string, string>;
  /** v1.8.0 C6: what 「AI に渡す形でコピー」 does: makes one PDF (unset), two, fails the clipboard or fails. */
  clipPdf?: "split" | "clipboard" | "error";
};

export type ClipPageFixture = {
  html?: string;
  /** Raw bytes in Base64 (for pages in another character set). */
  htmlBase64?: string;
  charset?: string;
  finalUrl?: string;
};

export type ClipImportFixture = {
  status: "added" | "failed" | "unsupported";
  item?: ClipItem;
  message?: string;
  skippedVideoBytes?: number;
};

export type ClipCollectionFixture = {
  autoImport?: boolean;
  items?: ClipItem[];
  modifiedAt?: number;
};

const INSTRUCTION_ROOT = "C:\\PublicDemo\\Instructions";

function createConfig(): AppConfig {
  return {
    $schema: "./config.schema.json",
    version: 3,
    groups: ["ショートカット", "資料", "リンク"],
    overlayPages: [
      { id: "tools", name: "ツール" },
      { id: "reference", name: "参考資料" },
    ],
    dictionaryOrder: ["sample-editor", "sample-documents", "reference-site"],
    buttons: [
      {
        id: "sample-editor",
        label: "サンプルエディター",
        icon: "□",
        group: "ショートカット",
        showInSidebar: true,
        showInOverlay: true,
        overlayPageId: "tools",
        aliases: ["editor", "編集"],
        description: "作業を始めるためのサンプルアプリ",
        actions: [
          { type: "open_app", payload: { path: "C:\\PublicDemo\\Apps\\SampleEditor.exe" } },
        ],
      },
      {
        id: "sample-documents",
        label: "サンプル資料",
        icon: "□",
        group: "資料",
        showInSidebar: true,
        showInOverlay: true,
        overlayPageId: "reference",
        aliases: ["documents", "資料"],
        description: "公開撮影用の架空フォルダ",
        actions: [{ type: "open_folder", payload: { path: "C:\\PublicDemo\\Documents" } }],
      },
      {
        id: "reference-site",
        label: "参考サイト",
        icon: "□",
        group: "リンク",
        showInSidebar: false,
        showInOverlay: true,
        overlayPageId: "reference",
        aliases: ["reference", "調べる"],
        description: "外部リンク表示のサンプル",
        actions: [{ type: "open_url", payload: { url: "https://example.invalid/public-demo" } }],
      },
    ],
    projects: [
      {
        id: "sample-learning",
        name: "サンプル学習",
        northStar: "小さな一手から理解を深める",
        weeklyFocus: true,
        nextStep: {
          text: "資料を1ページ読む",
          trigger: "サンプル資料",
          buttonIds: ["sample-documents"],
          defaultTimerMinutes: 25,
          shortTimerMinutes: 5,
          instructionPath: `${INSTRUCTION_ROOT}\\guide.md`,
          instructionOpenOnStart: false,
        },
        colorId: "blue",
      },
      {
        id: "sample-stretch",
        name: "ストレッチ",
        northStar: "無理なく体を整える",
        weeklyFocus: true,
        nextStep: {
          text: "5分だけ体を動かす",
          buttonIds: [],
          defaultTimerMinutes: 20,
          shortTimerMinutes: 5,
        },
        colorId: "green",
      },
    ],
    today: {
      date: FIXTURE_DATE,
      victory: { text: "最優先の一手を始める", done: false },
      candidateExcludedSourceKeys: [],
      selectionMutationTokens: {},
      items: [
        {
          text: "資料を1ページ読む",
          done: false,
          sourceKey: "project:sample-learning",
          projectId: "sample-learning",
        },
        {
          text: "机の上を5分だけ整える",
          done: true,
          sourceKey: "manual:fixture-cleanup",
        },
      ],
    },
    sourceCompletions: [],
    // V170 X2: the victory suggestions are the conditions achieved in the last three days. These
    // are the texts the suggestions showed before X2 (two Next Steps and the first wish), so the
    // suggestion tests and the victory-suggestions baseline keep the same chips.
    victoryHistory: [
      { text: "あとで確認するサンプル", date: "2026-08-10" },
      { text: "5分だけ体を動かす", date: "2026-08-11" },
      { text: "資料を1ページ読む", date: "2026-08-12" },
    ],
    inbox: [
      { id: "sample-later", text: "あとで確認するサンプル" },
      { id: "sample-weekend", text: "週末に試すアイデア", projectId: "sample-learning" },
    ],
    settings: {
      alwaysOnTop: false,
      focusHotkey: null,
      launcherHotkey: "Ctrl+K",
      miniHotkey: null,
      autoStart: false,
      defaultTimerMinutes: 25,
      shortTimerMinutes: 5,
      dayStartHour: 4,
      backupFolder: "C:\\PublicDemo\\Backups",
      backupKeep: 30,
      miniMode: true,
      miniWindowPosition: null,
      restartShortFirst: true,
      instructionFolders: [INSTRUCTION_ROOT],
      instructionFolderIdentities: [],
      instructionHotkey: null,
      // P10-11: the fixtures represent users who already finished the first-run guide.
      firstRunDoneAt: "2026-08-01T09:00:00+09:00",
    },
  };
}

function sessionRows(): RecentSessionEntry[] {
  return [
    {
      rowKey: "public-session-1",
      id: "public-session-1",
      date: FIXTURE_DATE,
      projectId: "sample-learning",
      label: "サンプル学習",
      startedAt: "08:40",
      minutes: 25,
      note: "資料の要点を確認した",
    },
    {
      rowKey: "public-session-2",
      id: "public-session-2",
      date: "2026-08-12",
      projectId: "sample-stretch",
      label: "ストレッチ",
      startedAt: "18:10",
      minutes: 10,
      note: "短いメニューを実行した",
    },
  ];
}

export function createPublicFixture(): VisualQaFixture {
  const config = createConfig();
  const recentSessions = sessionRows();
  const sessionSummary: SessionSummaryResponse = {
    date: FIXTURE_DATE,
    todayMinutes: 25,
    weekMinutes: 75,
    activeDays: 3,
    projects: [
      { projectId: "sample-learning", label: "サンプル学習", activeDays: 2, totalMinutes: 50 },
      { projectId: "sample-stretch", label: "ストレッチ", activeDays: 1, totalMinutes: 25 },
    ],
    allTimeProjects: [
      { projectId: "sample-learning", label: "サンプル学習", activeDays: 8, totalMinutes: 210 },
      { projectId: "sample-stretch", label: "ストレッチ", activeDays: 5, totalMinutes: 95 },
    ],
    recentSessions,
    path: "C:\\PublicDemo\\sessions.jsonl",
  };
  const sessionEntries: SessionEntriesResponse = {
    date: FIXTURE_DATE,
    entries: recentSessions.map((entry) => ({ ...entry, manual: false })),
    path: sessionSummary.path,
    warning: null,
  };
  const weeklyReview: WeeklyReviewResponse = {
    weekKey: "2026-W33",
    previousWeekStart: "2026-08-03",
    previousWeekEnd: "2026-08-09",
    totalMinutes: 75,
    activeDays: 3,
    projects: [
      { projectId: "sample-learning", label: "サンプル学習", sessionCount: 2, totalMinutes: 50 },
      { projectId: "sample-stretch", label: "ストレッチ", sessionCount: 1, totalMinutes: 25 },
    ],
  };
  return {
    name: "public",
    config,
    sessionSummary,
    sessionEntries,
    weeklyReview,
    todayNotes: ["公開撮影用の合成メモ"],
    notesHistory: [{ date: "2026-08-12", items: ["前日の合成メモ"] }],
    todayMinutes: 25,
    doNowCandidates: [
      { projectId: "sample-learning", reason: "manualOrder", restartEligible: false },
      { projectId: "sample-stretch", reason: "noToday", restartEligible: false },
    ],
  };
}

// Phase 9 fixtures: 5 colored Projects, several wishlist items and Sessions, and one
// Project-sourced Today item (with generation id) so Phase 9 flows can start from it.
function createPhase9Base(name: VisualQaFixture["name"]): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.name = name;
  const { config } = fixture;
  config.projects = [
    {
      ...config.projects[0],
      nextStep: { ...config.projects[0].nextStep!, generationId: "gen-learning-1" },
    },
    {
      ...config.projects[1],
      nextStep: { ...config.projects[1].nextStep!, generationId: "gen-stretch-1" },
    },
    {
      id: "sample-writing",
      name: "文章づくり",
      northStar: "毎日少しずつ書く",
      weeklyFocus: false,
      colorId: "violet",
      nextStep: {
        text: "見出しを3つ書き出す",
        generationId: "gen-writing-1",
        buttonIds: [],
        defaultTimerMinutes: 25,
        shortTimerMinutes: 5,
      },
    },
    {
      id: "sample-music",
      name: "音づくり",
      northStar: "短いループを1本仕上げる",
      weeklyFocus: false,
      colorId: "rose",
      nextStep: {
        text: "ドラムの音を1つ選ぶ",
        generationId: "gen-music-1",
        buttonIds: [],
        defaultTimerMinutes: 25,
        shortTimerMinutes: 5,
      },
    },
    {
      id: "sample-home",
      name: "暮らしの整理",
      northStar: "部屋を軽く保つ",
      weeklyFocus: false,
      colorId: "orange",
      nextStep: {
        text: "引き出しを1段だけ片づける",
        generationId: "gen-home-1",
        buttonIds: [],
        defaultTimerMinutes: 20,
        shortTimerMinutes: 5,
      },
    },
  ];
  config.inbox = [
    { id: "sample-later", text: "あとで確認するサンプル" },
    { id: "sample-weekend", text: "週末に試すアイデア", projectId: "sample-learning" },
    { id: "sample-book", text: "気になる本を1冊読み始める", projectId: "sample-writing" },
    { id: "sample-walk", text: "夕方に散歩する", projectId: "sample-stretch" },
    { id: "sample-shelf", text: "本棚の上を拭く", projectId: "sample-home" },
  ];
  fixture.doNowCandidates = config.projects.map((project, index) => ({
    projectId: project.id,
    reason: index === 0 ? "manualOrder" : "noToday",
    restartEligible: false,
  }));
  const extraSessions: RecentSessionEntry[] = [
    {
      rowKey: "phase9-session-3",
      id: "phase9-session-3",
      date: "2026-08-11",
      projectId: "sample-writing",
      label: "文章づくり",
      startedAt: "21:00",
      minutes: 15,
      note: "見出しの案を出した",
    },
    {
      rowKey: "phase9-session-4",
      id: "phase9-session-4",
      date: "2026-08-10",
      projectId: "sample-music",
      label: "音づくり",
      startedAt: "20:30",
      minutes: 30,
      note: "ループの土台を作った",
    },
  ];
  fixture.sessionSummary.recentSessions.push(...extraSessions);
  fixture.sessionEntries.entries.push(...extraSessions.map((entry) => ({ ...entry, manual: false })));
  return fixture;
}

/** Today 3/3 with one item done: Main, Settings, Records. */
export function createFullTodayFixture(): VisualQaFixture {
  const fixture = createPhase9Base("phase9-full");
  fixture.config.today.items = [
    {
      text: "資料を1ページ読む",
      done: false,
      sourceKey: "project:sample-learning",
      sourceGenerationId: "gen-learning-1",
      projectId: "sample-learning",
      shortTimerMinutes: 1,
    },
    { text: "机の上を5分だけ整える", done: true, sourceKey: "manual:fixture-cleanup" },
    { text: "週末に試すアイデア", done: false, sourceKey: "wishlist:sample-weekend" },
  ];
  return fixture;
}

/** Today 0/3 with 5 Next Steps and 5 wishlist items (10 candidates): the Today picker. */
export function createPickerFixture(): VisualQaFixture {
  const fixture = createPhase9Base("phase9-picker");
  fixture.config.today.items = [];
  return fixture;
}

/** Same data as the full fixture; the test starts one Timer to reach the running state. */
export function createRunningFixture(): VisualQaFixture {
  const fixture = createFullTodayFixture();
  fixture.name = "phase9-running";
  return fixture;
}

/** V160-B2: a small solid-color PNG, base64-encoded, so book tests render real images. */
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const body = new Uint8Array(typeBytes.length + data.length);
  body.set(typeBytes, 0);
  body.set(data, typeBytes.length);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(body, 4);
  view.setUint32(8 + data.length, crc32(body) >>> 0);
  return chunk;
}

export function bookPagePng(
  width: number,
  height: number,
  rgb: [number, number, number],
): string {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const header = new Uint8Array(13);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(0, width);
  headerView.setUint32(4, height);
  header[8] = 8;
  header[9] = 2;
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 3;
      raw[offset] = rgb[0];
      raw[offset + 1] = rgb[1];
      raw[offset + 2] = rgb[2];
    }
  }
  const parts = [
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", new Uint8Array(deflateSync(raw))),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return Buffer.from(png).toString("base64");
}

/**
 * v1.8.0 DOCS: a made-up picture for the public clip collection screenshot: a soft two-color
 * gradient with a few round shapes, the same for the same seed. No real photo is used.
 */
export function syntheticPhotoPng(width: number, height: number, seed: number): Buffer {
  const palettes: Array<[[number, number, number], [number, number, number], [number, number, number]]> = [
    [[52, 78, 120], [126, 170, 205], [236, 196, 106]],
    [[38, 72, 64], [118, 176, 150], [240, 226, 170]],
    [[86, 52, 96], [198, 132, 160], [250, 214, 170]],
    [[40, 44, 60], [96, 112, 150], [224, 132, 96]],
    [[70, 62, 44], [184, 156, 104], [246, 238, 214]],
    [[30, 58, 86], [70, 140, 176], [210, 236, 240]],
  ];
  const [top, bottom, accent] = palettes[seed % palettes.length];
  let state = seed * 2654435761 + 12345;
  const random = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const circles = Array.from({ length: 3 + (seed % 3) }, () => ({
    x: random() * width,
    y: height * (0.25 + random() * 0.6),
    r: Math.min(width, height) * (0.08 + random() * 0.22),
    alpha: 0.35 + random() * 0.45,
  }));
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = 2;
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    const t = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x += 1) {
      let color = [0, 1, 2].map((channel) => top[channel] + (bottom[channel] - top[channel]) * t);
      for (const circle of circles) {
        const distance = Math.hypot(x - circle.x, y - circle.y);
        const edge = Math.max(0, Math.min(1, circle.r - distance + 0.5));
        if (edge > 0) {
          const alpha = circle.alpha * edge;
          color = color.map((value, channel) => value * (1 - alpha) + accent[channel] * alpha);
        }
      }
      const offset = row + 1 + x * 3;
      raw[offset] = Math.round(color[0]);
      raw[offset + 1] = Math.round(color[1]);
      raw[offset + 2] = Math.round(color[2]);
    }
  }
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", new Uint8Array(deflateSync(raw))),
    pngChunk("IEND", new Uint8Array(0)),
  ];
  return Buffer.concat(parts);
}

const BOOK_PAGE_COLORS: Array<[number, number, number]> = [
  [244, 236, 214],
  [225, 236, 248],
  [233, 246, 231],
  [248, 233, 233],
  [243, 236, 251],
  [250, 244, 225],
  [226, 243, 244],
  [246, 232, 240],
];

/** V160-B2: a deterministic page set with a portrait ratio (the mock pages are portrait too). */
export function bookPages(count: number, width = 600, height = 840): string[] {
  return Array.from({ length: count }, (_, index) =>
    bookPagePng(width, height, BOOK_PAGE_COLORS[index % BOOK_PAGE_COLORS.length]),
  );
}