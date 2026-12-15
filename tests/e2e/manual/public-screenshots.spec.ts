import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createPublicFixture, FIXTURE_NOW, syntheticPhotoPng } from "../support/fixtures";
import { PUBLIC_CLIPS_NAME, publicClips } from "../support/publicClipFixtures";
import { installTauriMock } from "../support/tauriMock";

// V165 PR 3 (§3-2): PR 3 verification must not overwrite the published screenshots, so the output
// directory can be pointed somewhere else. The real release run uses docs/screenshots.
const SCREENSHOT_DIR = resolve(process.env.PUBLIC_SCREENSHOT_DIR ?? "docs/screenshots");
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe.configure({ mode: "serial" });

async function prepare(
  page: Page,
  route: string,
  windowLabel: string,
  viewport: { width: number; height: number },
  setup?: (fixture: ReturnType<typeof createPublicFixture>) => void,
) {
  const fixture = createPublicFixture();
  fixture.config.projects[0].iconId = "book";
  fixture.config.projects[1].iconId = "heart";
  fixture.config.projects[0].nextStep!.generationId = "gen-learning-1";
  fixture.config.projects[0].name = "読書";
  const reading = "気になっていた本を1ページ読む";
  fixture.config.projects[0].nextStep!.text = reading;
  fixture.config.today.items[0].text = reading;
  fixture.config.projects[0].nextStep!.trigger = "コーヒーを入れたら";
  fixture.config.today.victory.text = "本を開いて、ひとことメモを残す";
  const { buttons } = fixture.config;
  fixture.config.overlayPages = [
    { id: "tools", name: "ツール", colorId: "cyan" },
    { id: "reference", name: "参考資料", colorId: "amber" },
    { id: "reading", name: "読書", colorId: "violet" },
  ];
  buttons[0].label = "エディター";
  buttons[1].label = "読書フォルダ";
  buttons[1].overlayPageId = "reading";
  buttons[2].showInSidebar = true;
  for (const button of buttons) button.icon = null;
  for (const [id, label, group, overlayPageId, action] of [
    ["notes", "読書ノート", "資料", "reading", { type: "open_file", payload: { path: "C:\\PublicDemo\\Documents\\Notes.md" } }],
    ["calculator", "電卓", "ショートカット", "tools", { type: "open_app", payload: { path: "C:\\PublicDemo\\Apps\\Calculator.exe" } }],
    ["photos", "写真フォルダ", "資料", "reference", { type: "open_folder", payload: { path: "C:\\PublicDemo\\Photos" } }],
    ["library", "図書館", "リンク", "reading", { type: "open_url", payload: { url: "https://library.example/" } }],
    ["list", "読みたい本リスト", "資料", "reading", { type: "open_file", payload: { path: "C:\\PublicDemo\\Documents\\Books.txt" } }],
  ] as const) {
    buttons.push({
      id, label, group, overlayPageId, actions: [action], aliases: [],
      showInSidebar: id !== "list" && id !== "photos", showInOverlay: true,
    });
  }
  fixture.config.dictionaryOrder = buttons.map(button => button.id);
  fixture.config.projects.push(
    {
      id: "writing",
      name: "ブログ",
      iconId: "pen",
      colorId: "violet",
      nextStep: { text: "下書きに見出しを3つ書く", buttonIds: [], generationId: "writing-1" },
    },
    {
      id: "plants",
      name: "ベランダ菜園",
      iconId: "plant",
      colorId: "green",
      nextStep: { text: "バジルの鉢を日なたに移す", buttonIds: [], generationId: "plants-1" },
    },
  );
  await page.addInitScript(() =>
    localStorage.setItem(
      "life-launcher-v2-display-v1",
      JSON.stringify({ scene: 0, randomScene: false, period: 4, moving: false }),
    ),
  );
  setup?.(fixture);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(viewport);
  // v1.8.0: the JS-driven motions (the tree rows, the tabs) follow the reduced-motion setting; the
  // style below only stops the CSS ones. Without this a capture could catch a row half faded in.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, fixture, windowLabel);
  await page.goto(route);
  await expect(page.locator("main, [role=main]").first()).toBeVisible();
  await waitForBundledFonts(page);
  await page.addStyleTag({
    content:
      "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;cursor:none!important}",
  });
  return errors;
}

/** v1.8.0: waits until nothing on the page is still moving (CSS or Web Animations), then two
    frames more, so a capture never catches a motion half-way. */
async function settle(page: Page) {
  await page.evaluate(async () => document.fonts.ready);
  await page.waitForFunction(
    () => document.getAnimations().every((animation) => animation.playState !== "running"),
    undefined,
    { polling: 100 },
  );
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

test("@manual capture public main dashboard", async ({ page }) => {
  const errors = await prepare(page, "/", "main", { width: 1366, height: 864 }, ({ config }) => {
    for (const [id, name, text, iconId] of [
      ["home", "暮らし", "机の引き出しを1段片づける", "home"],
      ["photo", "写真", "週末に撮った写真を3枚選ぶ", "camera"],
      ["walk", "散歩", "公園まで歩く", "heart"],
      ["writing-notes", "日記", "今日の出来事を一つ書く", "pen"],
    ] as const) {
      config.projects.push({
        id,
        name,
        iconId,
        nextStep: { text, buttonIds: [], generationId: id + "-1" },
      });
    }
    config.today.items[0].sourceGenerationId = config.projects[0].nextStep!.generationId;
    config.today.items[1].done = true;
    config.today.items.push({
      text: "下書きに見出しを3つ書く",
      done: false,
      sourceKey: "project:writing",
      sourceGenerationId: "writing-1",
      projectId: "writing",
    });
  });
  await expect(page.locator(".doNowStartPrimary")).toBeVisible();
  await expect(page.locator(".todayHereBadge")).toBeVisible();
  await expect(page.getByRole("button", { name: /残り.*件を表示/ })).toBeInViewport();
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "main-dashboard.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public Today picker", async ({ page }) => {
  const errors = await prepare(page, "/", "main", { width: 1200, height: 780 }, ({ config }) => {
    config.today.items = [];
    config.projects = config.projects.slice(0, 3);
    const [reading, exercise, writing] = config.projects;
    exercise.name = "運動";
    exercise.nextStep!.text = "スクワットを10回する";
    config.inbox = [
      { id: "next-book", text: "次に読む本を探す", projectId: reading.id },
      { id: "stretch", text: "寝る前にストレッチをする", projectId: exercise.id },
      { id: "draft", text: "週末の散歩で撮った写真を選ぶ", projectId: writing.id },
    ];
  });
  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  const picker = page.getByRole("dialog", { name: "今日やるものを選ぶ" });
  for (const text of ["気になっていた本を1ページ読む", "スクワットを10回する"]) {
    await picker.locator(".todayPickerSource .todayPickerRow", { hasText: text })
      .getByRole("button", { name: "今日へ" }).click();
  }
  await page.mouse.move(1, 1);
  await expect(picker.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
  await settle(page);
  await expect(picker.locator(".todayPickerSource .todayPickerRow").last()).toBeInViewport({ ratio: 1 });
  await picker.screenshot({ path: resolve(SCREENSHOT_DIR, "today-picker.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public dictionary", async ({ page }) => {
  const errors = await prepare(page, "/?view=dictionary", "dictionary", {
    width: 810,
    height: 544,
  });
  await expect(page.locator(".dictionaryWindowShell")).toBeVisible();
  await page.mouse.move(1, 1);
  await expect(page.locator(".dictionaryTile")).toHaveCount(8);
  await expect(page.locator(".dictionaryTile").last()).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("エディター", { exact: true })).toBeVisible();
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "dictionary.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public instruction viewer", async ({ page }) => {
  const errors = await prepare(
    page,
    "/?view=instruction",
    "life-launcher-instruction",
    {
      width: 1080,
      height: 800,
    },
    (fixture) => {
      fixture.instructionDocuments = {
        "C:\\PublicDemo\\Instructions\\guide.md": [
          "# 読書ノートの作り方",
          "気になった一文を選び、自分の言葉で短く書き留めます。",
          "## 読む前に",
          "1. 前回のメモを開く。\n2. 今日知りたいことを一つだけ決める。",
          "## 1ページ読む",
          "見出しを眺めてから、気になった段落を読みます。",
          "> いちばん人に話したいことは何だろう？",
          "## メモを残す",
          "ページ番号と、一文でまとめた感想をノートに書きます。",
          "## 次回の準備",
          "続きを読みたいページにしおりを挟みます。",
        ].join("\n\n"),
      };
    },
  );
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  await root.getByRole("button", { name: "Instructionsを展開する" }).click();
  const guide = page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: "guide.md" });
  await guide.click();
  await expect(page.getByRole("navigation", { name: "ページ内目次" })).toBeVisible();
  // Every row of the opened folder is drawn (one capture missed the last one and faded two).
  for (const name of ["guide.md", "notes.txt", "reference.html"]) {
    await expect(
      page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: name }),
    ).toBeVisible();
  }
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "instruction-viewer.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public weekly planning", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await prepare(page, "/", "main", { width: 1280, height: 768 }, (fixture) => {
    fixture.config.sourceCompletions = [
      {
        id: "done-1",
        sourceType: "nextStep",
        sourceIdentity: "project:sample-learning:1",
        textSnapshot: "資料を1ページ読む",
        projectId: "sample-learning",
        completedAt: "2026-08-04T10:00:00+09:00",
      },
      {
        id: "done-2",
        sourceType: "wishlist",
        sourceIdentity: "wishlist:sample-weekend",
        textSnapshot: "週末に試すアイデア",
        projectId: "sample-learning",
        completedAt: "2026-08-06T10:00:00+09:00",
      },
      {
        id: "done-3",
        sourceType: "nextStep",
        sourceIdentity: "project:sample-stretch:1",
        textSnapshot: "5分だけ体を動かす",
        projectId: "sample-stretch",
        completedAt: "2026-08-08T10:00:00+09:00",
      },
    ];
  });
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  // The record view first settles on its own tab; choosing the week before that could be undone
  // (one capture showed ふりかえり selected).
  await expect(page.getByRole("tab", { name: "ふりかえり" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await settle(page);
  const weekTab = page.getByRole("tab", { name: "今週を決める" });
  await weekTab.click();
  await expect(weekTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".weeklyPlanning")).toBeVisible();
  await settle(page);
  await expect(weekTab).toHaveAttribute("aria-selected", "true");
  await page.mouse.move(1, 700);
  const marker = weekTab.locator(".recordsTabFace");
  await expect
    .poll(async () => {
      const tab = await weekTab.boundingBox();
      const face = await marker.boundingBox();
      return tab && face ? Math.abs(tab.x - face.x) : Infinity;
    })
    .toBeLessThan(3);
  await expect(page.locator(".weeklyPlanning")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "weekly-planning.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public clip collection", async ({ page }) => {
  // v1.8.0 DOCS: a clip collection with made-up posts and an article (no real person or post);
  // the saved pictures are drawn here (syntheticPhotoPng), never fetched.
  // v1.8.0 (利用者 2026-12-12「音楽に寄っていて一般的じゃない」): everyday topics (publicClips).
  const path = `C:\\PublicDemo\\Instructions\\${PUBLIC_CLIPS_NAME}`;
  const pictures = new Map<string, Buffer>();
  const missing: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 404) missing.push(response.url());
  });
  await page.route("http://asset.localhost/**", (route) => {
    const name =
      decodeURIComponent(new URL(route.request().url()).pathname).split(/[\\/]/).at(-1) ?? "";
    if (!pictures.has(name)) {
      const seed = [...name].reduce((sum, character) => sum + character.charCodeAt(0), 0);
      const avatar = name.includes("avatar");
      pictures.set(
        name,
        avatar ? syntheticPhotoPng(96, 96, seed) : syntheticPhotoPng(640, 360, seed),
      );
    }
    return name.endsWith(".png")
      ? route.fulfill({ status: 200, contentType: "image/png", body: pictures.get(name) })
      : route.fulfill({ status: 404, body: "" });
  });
  const errors = await prepare(
    page,
    `/?view=instruction&path=${encodeURIComponent(path)}`,
    "life-launcher-instruction",
    { width: 1080, height: 800 },
    (fixture) => {
      fixture.instructionExtraEntries = [
        {
          name: PUBLIC_CLIPS_NAME,
          path,
          kind: "file",
          extension: "clips",
          modifiedAt: 1,
          readOnly: false,
        },
      ];
      // Sizes like real saved pictures and videos (the eyebrow shows their total); the first post's
      // link card has no picture, so the next card shows too.
      fixture.clipCollections = { [path]: { items: publicClips(), modifiedAt: 1 } };
    },
  );
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  await root.getByRole("button", { name: "Instructionsを展開する" }).click();
  await expect(
    page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: PUBLIC_CLIPS_NAME }),
  ).toBeVisible();
  await expect(page.locator(".clipCard").first()).toBeVisible();
  await page.mouse.move(1070, 790);
  // Every picture on the screen is drawn before the capture.
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLImageElement>(".clipCollection img")].every(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "clips.png") });
  // The saved videos are not served (their first frames are), so only their 404 is allowed.
  expect(missing.filter((url) => !url.endsWith(".mp4"))).toEqual([]);
  expect(errors.filter((error) => !error.includes("status of 404"))).toEqual([]);
});

test("@manual create public screenshot contact sheet", async ({ page }) => {
  const items = [
    ["Main dashboard", "main-dashboard.png"],
    ["Today's Three", "today-picker.png"],
    ["Dictionary", "dictionary.png"],
    ["Instruction viewer", "instruction-viewer.png"],
    ["Clip collection", "clips.png"],
    ["Weekly planning", "weekly-planning.png"],
  ].map(([label, file]) => ({
    label,
    source: `data:image/png;base64,${readFileSync(resolve(SCREENSHOT_DIR, file)).toString("base64")}`,
  }));
  await page.setViewportSize({ width: 1280, height: 920 });
  await page.setContent(`<!doctype html><html><head><style>
    *{box-sizing:border-box}body{margin:0;padding:24px;background:#11110f;color:#f4f1e8;font:16px Arial,sans-serif}
    h1{font-size:24px;margin:0 0 20px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
    figure{margin:0;padding:12px;background:#1c1b17;border:1px solid #403d32;border-radius:6px}
    figure:first-child{grid-column:1/-1}img{display:block;width:100%;height:auto;border:1px solid #302e27}
    figcaption{margin-top:10px;font-weight:600}
  </style></head><body><h1>Life Launcher public screenshots</h1><div class="grid">
    ${items.map((item) => `<figure><img src="${item.source}" alt=""><figcaption>${item.label}</figcaption></figure>`).join("")}
  </div></body></html>`);
  await page.evaluate(() => Promise.all(Array.from(document.images, (image) => image.decode())));
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "contact-sheet.png"), fullPage: true });
});

test("@manual record the start and resume sequence", async ({ page }) => {
  const frames = process.env.PUBLIC_DEMO_FRAMES;
  if (!frames) return;
  mkdirSync(frames, { recursive: true });
  const errors = await prepare(page, "/", "main", { width: 1160, height: 620 }, ({ config }) => {
    config.today.items = [];
    config.projects = config.projects.slice(0, 1);
    config.inbox = [];
  });
  let i = 0;
  const shot = async () => {
    await settle(page);
    const close = page.getByRole("button", { name: "通知を閉じる" }).first();
    if (await close.isVisible()) await close.click();
    await expect(page.locator(".toastStack .toast")).toHaveCount(0);
    await page.mouse.move(1, 600);
    await settle(page);
    await page.screenshot({ path: resolve(frames, `${i++}.png`) });
  };
  const start = page.locator(".doNowStartPrimary");
  await expect(start).toBeVisible();
  await shot();
  await start.click();
  await page.clock.fastForward(12000);
  await expect(page.locator(".timerControls").first()).toBeVisible();
  // Caption only the demo frame that jumps from countdown to expiry.
  await page.evaluate(() => {
    const caption = document.createElement("div");
    caption.id = "demo-time-caption";
    caption.textContent = "デモ用に5分間を短縮";
    caption.style.cssText =
      "position:fixed;bottom:12px;right:16px;z-index:9999;padding:7px 14px;" +
      "background:#1c1b17;color:#ffda83;border:1px solid #72603d;border-radius:8px;" +
      "font:600 14px 'Noto Sans JP Variable',sans-serif;pointer-events:none";
    document.body.appendChild(caption);
  });
  await shot();
  await page.locator("#demo-time-caption").evaluate((node) => node.remove());
  await page.clock.fastForward(289000);
  const dialog = page.getByRole("dialog", { name: "タイマー満了" });
  await expect(dialog).toBeVisible();
  await shot();
  const note = "第3章の図を見直す";
  await dialog.getByLabel("次はここから(任意)").fill(note);
  await shot();
  await dialog.getByRole("button", { name: "終わる", exact: true }).click();
  const next = page.getByRole("button", { name: "次の一手を見る" });
  await expect(next).toBeVisible();
  await shot();
  await next.click();
  await page.getByRole("button", { name: "候補をもう一度見る" }).click();
  await expect(page.locator(".doNowResumeText")).toHaveText(note);
  await shot();
  expect(errors).toEqual([]);
});
