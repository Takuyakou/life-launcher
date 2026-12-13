import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  bookPages,
  createFullTodayFixture,
  createPublicFixture,
  FIXTURE_NOW,
  type VisualQaFixture,
} from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V170 S0-1: computed-style snapshots for `npm run style:compare`.
//
// Every test is tagged @manual @style, so it never runs in CORE / FULL / visual, and
// scripts/style-compare.mjs selects exactly these with --project=manual --grep "@style".
// The harness is described in scripts/style-snapshot-diff.mjs and scripts/style-compare.mjs.
//
// Each scene: fixed fixture (synthetic data only), fixed viewport, clock frozen after load,
// animations / transitions / caret / cursor disabled, every element's computed style collected
// into one JSON file per scene. Scenes (the plan's list):
//   main sizes (4), main states (8), hover / keyboard (6), dialogs (13), menus (3),
//   settings tabs (5), records tabs (3), mini (2), dictionary (5), instruction viewer (3),
//   reduced motion (1) — 53 scenes.

const SNAPSHOT_DIR = resolve(process.env.STYLE_SNAPSHOT_DIR ?? ".tmp/style-snapshots/current");
mkdirSync(SNAPSHOT_DIR, { recursive: true });

const VIEW = { width: 1366, height: 768 };
const DIALOG_VIEW = { width: 1366, height: 900 };
const PROPS = [
  // box and position
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "box-sizing",
  "overflow-x",
  "overflow-y",
  "visibility",
  "opacity",
  // layout
  "flex-direction",
  "flex-wrap",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "align-items",
  "align-self",
  "justify-content",
  "gap",
  "grid-template-columns",
  "grid-template-rows",
  "grid-column",
  "grid-row",
  "order",
  // spacing
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  // colour
  "color",
  "background-color",
  "background-image",
  "fill",
  "stroke",
  // type
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-decoration-line",
  "text-transform",
  "white-space",
  "text-overflow",
  // border
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "outline-width",
  "outline-style",
  "outline-color",
  "outline-offset",
  // shadow and effects
  "box-shadow",
  "text-shadow",
  "filter",
  "backdrop-filter",
  "transform",
  // stacking
  "z-index",
  "isolation",
  "mix-blend-mode",
];
const PSEUDO_PROPS = ["content", ...PROPS];

type CollectedElement = { key: string; styles: Record<string, string | number> };

/**
 * Runs inside the page. Collects every element under <body> (body included) and every ::before /
 * ::after that actually generates a box, with a key built from the DOM path (tag + sorted classes +
 * same-tag index), so an added / removed / reordered element always changes the snapshot.
 */
function collectInPage(input: { sceneId: string; props: string[]; pseudoProps: string[] }): {
  sceneId: string;
  viewport: { width: number; height: number };
  elementCount: number;
  elements: CollectedElement[];
} {
  const round = (value: number) => {
    const rounded = Math.round(value * 2) / 2;
    return rounded === 0 ? 0 : rounded;
  };
  const keyOf = (element: Element): string => {
    if (element === document.body) return "body";
    const parts: string[] = [];
    let node: Element | null = element;
    while (node && node !== document.body) {
      const tag = node.tagName.toLowerCase();
      const classes = Array.from(node.classList).sort().join(".");
      const parent = node.parentElement;
      let index = 1;
      if (parent) {
        const sameTag = Array.from(parent.children).filter(
          (child) => child.tagName === node!.tagName,
        );
        index = sameTag.indexOf(node) + 1;
      }
      parts.unshift(`${tag}${classes ? `.${classes}` : ""}[${index}]`);
      node = parent;
    }
    return `body>${parts.join(">")}`;
  };
  const origin = window.location.origin;
  const normalize = (value: string) =>
    origin && value.includes(origin) ? value.split(origin).join("") : value;
  const read = (element: Element, pseudo: string | null, elementKey: string) => {
    const styles: Record<string, string | number> = {};
    const computed = getComputedStyle(element, pseudo);
    if (!pseudo) {
      const rect = element.getBoundingClientRect();
      styles["rect.x"] = round(rect.x);
      styles["rect.y"] = round(rect.y);
      styles["rect.width"] = round(rect.width);
      styles["rect.height"] = round(rect.height);
    }
    const properties = pseudo ? input.pseudoProps : input.props;
    for (const property of properties) {
      styles[property] = normalize(computed.getPropertyValue(property));
    }
    return { key: elementKey, styles };
  };
  const excluded = new Set(["SCRIPT", "STYLE", "NOSCRIPT"]);
  const elements: CollectedElement[] = [];
  const walk = (element: Element) => {
    if (excluded.has(element.tagName)) return;
    const elementKey = keyOf(element);
    elements.push(read(element, null, elementKey));
    for (const pseudo of ["::before", "::after"] as const) {
      const content = normalize(getComputedStyle(element, pseudo).getPropertyValue("content"));
      if (content !== "none" && content !== "normal") {
        elements.push(read(element, pseudo, `${elementKey}${pseudo}`));
      }
    }
    for (const child of Array.from(element.children)) walk(child);
  };
  if (document.body) walk(document.body);
  elements.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
  return {
    sceneId: input.sceneId,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    elementCount: elements.length,
    elements,
  };
}

type WindowLabel = "main" | "dictionary" | "life-launcher-instruction" | "life-launcher-mini";

type Scene = {
  id: string;
  viewport: { width: number; height: number };
  route?: string;
  windowLabel?: WindowLabel;
  ready: string;
  fixture?: () => VisualQaFixture;
  reducedMotion?: "reduce";
  act?: (page: Page) => Promise<void>;
};

// --- fixtures ------------------------------------------------------------------------------

function emptyFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.config.projects = [];
  fixture.config.inbox = [];
  fixture.config.today.items = [];
  return fixture;
}

/** Registered projects, but nothing chosen for today (the empty box of the today list). */
function todayEmptyFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.config.today.items = [];
  return fixture;
}

function firstRunFixture(): VisualQaFixture {
  const fixture = emptyFixture();
  delete fixture.config.settings.firstRunDoneAt;
  return fixture;
}

function noNextStepFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  for (const project of fixture.config.projects) project.nextStep = undefined;
  return fixture;
}

const BOOK_FOLDER = "C:\\PublicDemo\\Instructions\\教材";
const BOOK_PATH = `${BOOK_FOLDER}\\英単語ドリル.zip`;

function bookFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.instructionExtraEntries = [
    { name: "教材", path: BOOK_FOLDER, kind: "folder", readOnly: false },
    {
      name: "英単語ドリル.zip",
      path: BOOK_PATH,
      kind: "file",
      extension: "zip",
      size: 1024,
      modifiedAt: 5,
      readOnly: true,
    },
  ];
  fixture.instructionBookPages = { [BOOK_PATH]: { pages: bookPages(8) } };
  return fixture;
}

function instructionRoute(path: string): string {
  return `/?view=instruction&path=${encodeURIComponent(path)}`;
}

// --- scene helpers -------------------------------------------------------------------------

/** The page clock is frozen after loading, so animations only move when we advance it. */
async function settle(page: Page) {
  await page.clock.runFor(700);
  await page.clock.runFor(50);
}

/** Moves animations along between two actions (the clock is frozen, so they need a push). */
async function advance(page: Page, milliseconds = 400) {
  await page.clock.runFor(milliseconds);
}

async function hover(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`cannot hover ${selector}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await settle(page);
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "設定を開く" }).click();
  await advance(page);
  await expect(page.getByRole("dialog", { name: "設定" })).toBeVisible();
}

async function openRecords(page: Page) {
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  await advance(page);
  await expect(page.locator(".recordsView")).toBeVisible();
}

/** A point of the top bar where a press drags the window (the header itself, not a child). */
async function topBarDragPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>("header.topBar");
    if (!header) return null;
    const rect = header.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    for (let x = rect.left + 4; x < rect.right - 4; x += 4) {
      const hit = document.elementFromPoint(x, y);
      if (hit === header) return { x, y };
    }
    return null;
  });
  if (!point) throw new Error("no empty point in the top bar");
  return point;
}

async function startPlannedTimer(page: Page) {
  await page
    .locator(".todayRow")
    .first()
    .getByRole("button", { name: "短時間タイマー1分で開始" })
    .click();
  await advance(page, 300);
}

const IMPORT_ANSWER = JSON.stringify({ lifeLauncherImport: 1, projects: [], wishes: [] });

// The import preview normally comes from Rust; the mock has no preview_import, so this scene
// answers it locally (same shape as ImportPreviewResponse) to reach the preview state.
const IMPORT_PREVIEW = {
  preview: {
    newProjects: [
      {
        key: "p0",
        name: "英語",
        color: "lime",
        goal: "字幕なしで映画を楽しむ",
        nextStep: "音声モードを開いて5分だけ話す",
      },
    ],
    existingProjects: [],
    nextSteps: [
      {
        key: "p0.step",
        projectKey: "p0",
        project: "英語",
        text: "音声モードを開いて5分だけ話す",
        action: "insert",
        reason: null,
        minutes: 20,
        shortMinutes: 5,
      },
    ],
    wishes: [],
    rejected: [],
    ignored: [],
    merged: [],
    skipped: [],
    counts: { newProjects: 1, existingProjects: 0, nextSteps: 1, wishes: 0, rejected: 0 },
  },
  fingerprint: "fp-style-snapshot",
};

// --- scenes --------------------------------------------------------------------------------

const SCENES: Scene[] = [
  // 1. main sizes
  {
    id: "main-standard-1366",
    viewport: VIEW,
    ready: ".mainScrollContent",
  },
  {
    id: "main-large-1366",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: () => {
      const fixture = createPublicFixture();
      fixture.config.settings.mainDisplaySize = "large";
      return fixture;
    },
  },
  {
    id: "main-xlarge-1366",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: () => {
      const fixture = createPublicFixture();
      fixture.config.settings.mainDisplaySize = "xlarge";
      return fixture;
    },
  },
  {
    id: "main-min-860",
    viewport: { width: 860, height: 560 },
    ready: ".mainScrollContent",
  },

  // 2. main states
  {
    id: "first-run",
    viewport: VIEW,
    ready: ".firstRunBand",
    fixture: firstRunFixture,
  },
  {
    id: "empty-boxes",
    viewport: VIEW,
    ready: ".doNowBand",
    fixture: emptyFixture,
  },
  {
    id: "today-three",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
  },
  {
    id: "timer-running",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await startPlannedTimer(page);
      await expect(page.getByRole("button", { name: "タイマーを大きく表示" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "timer-expanded",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await startPlannedTimer(page);
      await page.getByRole("button", { name: "タイマーを大きく表示" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "拡大タイマー" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "timer-complete",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await startPlannedTimer(page);
      await page.clock.fastForward(61_000);
      await expect(page.getByRole("dialog", { name: "タイマー満了" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "donow-hold",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await startPlannedTimer(page);
      await page.clock.fastForward(61_000);
      await page
        .getByRole("dialog", { name: "タイマー満了" })
        .getByRole("button", { name: "終わる" })
        .click();
      await page.clock.fastForward(1_200);
      await expect(page.getByRole("dialog", { name: "一手進みました" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "toast",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      // v2.0.1: the row's buttons take the pointer only while the row is hovered (v2.0.0).
      await hover(page, ".todayRow");
      await page.locator(".todayRow").first().locator(".todayRemoveButton").click();
      await expect(page.locator(".toast").last()).toBeVisible();
      await settle(page);
    },
  },

  // 3. hover / keyboard
  {
    id: "hover-donow-start",
    viewport: VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await hover(page, ".doNowStartPrimary");
    },
  },
  {
    id: "hover-today-item",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await hover(page, ".todayRow");
    },
  },
  {
    id: "hover-nextstep-row",
    viewport: VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await hover(page, ".nextStepCard");
    },
  },
  {
    id: "hover-sidebar-button",
    viewport: VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await hover(page, ".sidebar .quickButton");
    },
  },
  {
    id: "hover-empty-box",
    viewport: VIEW,
    ready: ".mainScrollContent",
    // v2.0.1: with nothing registered, v2.0.0 shows the empty home instead of this box.
    fixture: todayEmptyFixture,
    act: async (page) => {
      await hover(page, ".todayEmptyState");
    },
  },
  {
    id: "focus-ring",
    viewport: VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      for (let index = 0; index < 4; index += 1) await page.keyboard.press("Tab");
      await settle(page);
    },
  },

  // 4. dialogs and menus
  {
    id: "dialog-nextstep-edit",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await page
        .locator('.nextStepRow[data-project-id="sample-stretch"]')
        .click({ button: "right" });
      await advance(page, 300);
      await page.getByRole("menuitem", { name: "次の一手を編集", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "次の一手を編集" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-nextstep-wishlist",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    fixture: noNextStepFixture,
    act: async (page) => {
      await page.getByRole("button", { name: "次の一手を設定", exact: true }).first().click();
      await advance(page, 900);
      const editor = page.locator(".nextStepEditDialog");
      await editor.getByRole("tab", { name: /やりたいことから選ぶ/ }).click();
      await advance(page, 400);
      await expect(editor.locator(".nextStepWishlistCandidate").first()).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-nextstep-new",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    fixture: noNextStepFixture,
    act: async (page) => {
      await page.getByRole("button", { name: "次の一手を設定", exact: true }).first().click();
      await advance(page, 400);
      await expect(page.locator(".nextStepEditDialog")).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-project-edit",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await page.locator(".nextStepCard").first().click({ button: "right" });
      await advance(page, 300);
      await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "プロジェクトを編集" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-today-picker",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "今日やるものを選ぶ" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-import-empty",
    viewport: DIALOG_VIEW,
    ready: ".doNowBand",
    fixture: emptyFixture,
    act: async (page) => {
      await page.locator(".doNowBand").getByRole("button", { name: "まとめて取り込む" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "まとめて取り込む" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-import-parsed",
    viewport: DIALOG_VIEW,
    ready: ".doNowBand",
    fixture: emptyFixture,
    act: async (page) => {
      await page.evaluate((response) => {
        const target = window as unknown as {
          __TAURI_INTERNALS__: {
            invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
          };
        };
        const original = target.__TAURI_INTERNALS__.invoke;
        target.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
          if (command === "preview_import") return response;
          return original(command, args);
        };
      }, IMPORT_PREVIEW);
      await page.locator(".doNowBand").getByRole("button", { name: "まとめて取り込む" }).click();
      await advance(page, 400);
      const dialog = page.getByRole("dialog", { name: "まとめて取り込む" });
      await dialog.getByLabel("取り込みのJSON").fill(IMPORT_ANSWER);
      await advance(page, 900);
      await advance(page, 900);
      await expect(dialog.locator(".importGroup").first()).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-confirm-delete",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await page
        .locator(".nextStepCard", { hasText: "ストレッチ" })
        .first()
        .click({ button: "right" });
      await advance(page, 300);
      await page.getByRole("menuitem", { name: "プロジェクトを削除" }).click();
      await advance(page, 400);
      await expect(
        page.getByRole("dialog", { name: "プロジェクトを削除しますか？" }),
      ).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-record-add",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await openRecords(page);
      await page.getByRole("tab", { name: "すべての記録" }).click();
      await advance(page, 300);
      await page.getByRole("button", { name: "実行記録を追加" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "実行記録を追加" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-record-edit",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await openRecords(page);
      await page.getByRole("tab", { name: "すべての記録" }).click();
      await advance(page, 300);
      const row = page.locator(".recordsCompactRow").first();
      await row.focus();
      await row.press("Shift+F10");
      await advance(page, 300);
      await page.getByRole("menuitem", { name: "編集" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "実行記録を編集" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-search-typing",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await page.keyboard.press("Control+f");
      await advance(page, 400);
      const dialog = page.getByRole("dialog", { name: "検索" });
      await dialog.getByRole("combobox").fill("資料");
      await expect(dialog.getByRole("listbox")).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-search-empty",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await page.keyboard.press("Control+f");
      await advance(page, 400);
      const dialog = page.getByRole("dialog", { name: "検索" });
      await dialog.getByRole("combobox").fill("zzzzzzz");
      await expect(dialog.locator(".searchPaletteEmpty")).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dialog-guide",
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await openSettings(page);
      await page.getByRole("button", { name: "使い方を開く" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "使い方" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "menu-topbar-window",
    viewport: VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      const point = await topBarDragPoint(page);
      await page.mouse.click(point.x, point.y, { button: "right" });
      const menu = page.getByRole("menu", { name: "操作メニュー" });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: "最小化" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "menu-today-item",
    viewport: VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await page.locator(".todayRow").first().click({ button: "right" });
      await expect(page.getByRole("menuitem", { name: "今日の3件から外す" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "menu-sidebar-button",
    viewport: VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await page.locator(".sidebar .quickButton").first().click({ button: "right" });
      await expect(page.getByRole("menu", { name: "操作メニュー" })).toBeVisible();
      await settle(page);
    },
  },

  // 5. settings and records tabs
  ...(
    [
      ["basic", "基本"],
      ["shortcuts", "ショートカット"],
      ["instructions", "手順書"],
      ["backup", "バックアップ"],
      ["maintenance", "メンテナンス"],
    ] as const
  ).map(([key, label]): Scene => ({
    id: `settings-${key}`,
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    act: async (page) => {
      await openSettings(page);
      await page.getByRole("dialog", { name: "設定" }).getByRole("tab", { name: label }).click();
      await advance(page, 300);
      await expect(
        page.locator(".settingsSection:not(.settingsSection--hidden)").first(),
      ).toBeVisible();
      await settle(page);
    },
  })),
  ...(
    [
      ["review", "ふりかえり"],
      ["planning", "今週を決める"],
      ["all", "すべての記録"],
    ] as const
  ).map(([key, label]): Scene => ({
    id: `records-${key}`,
    viewport: DIALOG_VIEW,
    ready: ".mainScrollContent",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await openRecords(page);
      await page.getByRole("tab", { name: label }).click();
      await advance(page, 300);
      await expect(page.locator(".recordsTabPanel")).toBeVisible();
      await settle(page);
    },
  })),

  // 6. mini window
  {
    id: "mini-idle",
    viewport: { width: 340, height: 120 },
    route: "/?view=mini",
    windowLabel: "life-launcher-mini",
    ready: ".miniShell",
  },
  {
    id: "mini-running",
    viewport: { width: 340, height: 120 },
    route: "/?view=mini",
    windowLabel: "life-launcher-mini",
    ready: ".miniShell",
    fixture: createFullTodayFixture,
    act: async (page) => {
      await page.evaluate(() => {
        const control = (
          window as unknown as {
            __LIFE_LAUNCHER_VISUAL_QA__: {
              emit: (event: string, payload?: unknown) => void;
            };
          }
        ).__LIFE_LAUNCHER_VISUAL_QA__;
        control.emit("mini-timer-snapshot", {
          active: true,
          label: "サンプル学習",
          actionText: "資料を1ページ読む",
          mode: "countdown",
          remainingClock: "24:55",
          paused: false,
          progressPercent: 1,
          projectId: "sample-learning",
          projectName: "サンプル学習",
          projectColorId: "blue",
        });
      });
      await expect(page.locator(".timerStateBadge")).toHaveText("実行中");
      await settle(page);
    },
  },

  // 7. dictionary window
  {
    id: "dictionary-all",
    viewport: { width: 1000, height: 640 },
    route: "/?view=dictionary",
    windowLabel: "dictionary",
    ready: ".dictionaryWindowShell",
  },
  {
    id: "dictionary-page",
    viewport: { width: 1000, height: 640 },
    route: "/?view=dictionary",
    windowLabel: "dictionary",
    ready: ".dictionaryWindowShell",
    act: async (page) => {
      await page.getByRole("tab", { name: /参考資料/ }).click();
      await advance(page, 300);
      await expect(page.locator(".dictionaryTile").first()).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dictionary-search",
    viewport: { width: 1000, height: 640 },
    route: "/?view=dictionary",
    windowLabel: "dictionary",
    ready: ".dictionaryWindowShell",
    act: async (page) => {
      await page.getByRole("searchbox", { name: "辞書を検索" }).fill("サンプル");
      await advance(page, 500);
      await expect(page.locator(".dictionarySearchResult").first()).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dictionary-menu",
    viewport: { width: 1000, height: 640 },
    route: "/?view=dictionary",
    windowLabel: "dictionary",
    ready: ".dictionaryWindowShell",
    act: async (page) => {
      await page.locator(".dictionaryTile").first().click({ button: "right" });
      await expect(page.getByRole("menuitem", { name: "編集" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "dictionary-edit",
    viewport: { width: 1000, height: 640 },
    route: "/?view=dictionary",
    windowLabel: "dictionary",
    ready: ".dictionaryWindowShell",
    act: async (page) => {
      await page.locator(".dictionaryTile").first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "編集" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "ボタン編集" })).toBeVisible();
      await settle(page);
    },
  },

  // 8. instruction viewer
  {
    id: "instruction-markdown",
    viewport: { width: 1180, height: 780 },
    route: instructionRoute("C:\\PublicDemo\\Instructions\\guide.md"),
    windowLabel: "life-launcher-instruction",
    ready: ".instructionTreeRow",
  },
  {
    id: "instruction-rename",
    viewport: { width: 1180, height: 780 },
    route: instructionRoute("C:\\PublicDemo\\Instructions\\guide.md"),
    windowLabel: "life-launcher-instruction",
    ready: ".instructionTreeRow",
    act: async (page) => {
      const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
      await root.getByRole("button", { name: /を展開する/ }).click();
      await advance(page, 300);
      await page.locator(".instructionTreeRow", { hasText: "guide.md" }).click({ button: "right" });
      await advance(page, 300);
      await page.getByRole("menuitem", { name: "名前を変更" }).click();
      await advance(page, 400);
      await expect(page.getByRole("dialog", { name: "手順書操作" })).toBeVisible();
      await settle(page);
    },
  },
  {
    id: "instruction-book",
    viewport: { width: 1180, height: 780 },
    route: instructionRoute(BOOK_PATH),
    windowLabel: "life-launcher-instruction",
    ready: ".bookPane",
    fixture: bookFixture,
    act: async (page) => {
      await page.clock.runFor(500);
      await expect(page.locator(".bookPageLayer--current img").first()).toBeVisible();
      await settle(page);
    },
  },

  // 9. reduced motion
  {
    id: "reduced-motion-main",
    viewport: VIEW,
    ready: ".mainScrollContent",
    reducedMotion: "reduce",
  },
];

type CollectedSnapshot = {
  sceneId: string;
  viewport: { width: number; height: number };
  elementCount: number;
  elements: Array<{ key: string; styles: Record<string, string | number> }>;
};

async function capture(page: Page, scene: Scene) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  if (scene.reducedMotion) await page.emulateMedia({ reducedMotion: scene.reducedMotion });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(scene.viewport);
  const fixture = scene.fixture?.() ?? createPublicFixture();
  await installTauriMock(page, fixture, scene.windowLabel ?? "main");
  // v2.0.1: v2.0.0 picks a scene at random on every start, and the chip's name changed the
  // widths in the top bar between the two sides. Both sides take the mountain scene, as the
  // visual project does (a scene that changes it later keeps its own choice).
  await page.addInitScript(() => {
    const key = "life-launcher-v2-display-v1";
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ scene: 0, randomScene: false }));
    }
  });
  await page.goto(scene.route ?? "/");
  await waitForBundledFonts(page);
  await expect(page.locator(scene.ready).first()).toBeVisible();
  // Freeze the fake clock at a fixed moment after loading, so animation progress never depends on
  // how long this machine took to load the page.
  await page.clock.pauseAt(new Date(FIXTURE_NOW).getTime() + 30_000);
  await page.addStyleTag({
    content:
      "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;cursor:none!important}",
  });
  await scene.act?.(page);
  await settle(page);

  const snapshot = (await page.evaluate(collectInPage, {
    sceneId: scene.id,
    props: PROPS,
    pseudoProps: PSEUDO_PROPS,
  })) as CollectedSnapshot;

  writeFileSync(
    resolve(SNAPSHOT_DIR, `${scene.id}.json`),
    `${JSON.stringify(snapshot, null, 2)}\n`,
    "utf8",
  );
  expect(snapshot.elementCount).toBeGreaterThan(0);
  expect(errors).toEqual([]);
}

for (const scene of SCENES) {
  test(`@manual @style ${scene.id}`, async ({ page }) => {
    await capture(page, scene);
  });
}
