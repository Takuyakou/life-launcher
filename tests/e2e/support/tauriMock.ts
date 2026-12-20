import { test, type Page } from "@playwright/test";
import type { ClipCollectionFixture, VisualQaFixture } from "./fixtures";

const TEST_PATHS = {
  config: "C:\\\\PublicDemo\\\\config.json",
  sessions: "C:\\\\PublicDemo\\\\sessions.jsonl",
  notes: "C:\\\\PublicDemo\\\\notes.json",
};

// Record only: failed requests and same-origin answers of 400 or more, so a page that
// loses its stylesheet under load shows why in the report. It never fails a test.
function recordQaNetwork(page: Page): void {
  const note = (description: string) => {
    try {
      test.info().annotations.push({ type: "qa-net", description });
    } catch {
      console.warn("[qa-net]", description);
    }
  };
  page.on("requestfailed", (request) => {
    note(`failed ${request.url()} ${request.failure()?.errorText ?? ""}`);
  });
  page.on("response", (response) => {
    if (response.status() < 400) return;
    const url = new URL(response.url());
    const frameUrl = response.frame().url();
    if (frameUrl.startsWith("http") && new URL(frameUrl).origin !== url.origin) return;
    note(`status ${response.status()} ${response.url()}`);
  });
}

export async function installTauriMock(
  page: Page,
  fixture: VisualQaFixture,
  currentWindowLabel = "main",
  softwareResetRecovery: unknown = null,
  options: {
    cleanStartReset?: boolean;
    cleanStartNow?: string;
    rolloverOnLoadConfig?: boolean;
    /** テスト用の起動（普段のデータから切り離した起動）として動かす。 */
    testProfile?: boolean;
    /** load_config が「保存を止めている」を返す（P10-11 のはじめての案内の条件用）。 */
    saveBlocked?: boolean;
    dailyBackupFailure?: string;
    homeCandidateDelay?: number;
    /** V165 PR 3.11: what `take_launch_request` returns once (e.g. "dictionary"). */
    launchRequest?: string | null;
    /** V165 PR 3.11: the dictionary's Start menu shortcut. */
    dictionaryShortcut?: { supported: boolean; exists: boolean; failCreate?: string };
    /**
     * V165 PR 3.12: icon cache answers. When set, `ensure_button_icon_cache` gives every button a
     * cached icon file, except the ids in `missing` (their file or folder cannot be read).
     */
    iconCache?: { missing?: string[] };
    /**
     * V165 PR 4a.7: answer `is_visible` for the dictionary window from its own show/hide (it starts
     * hidden), instead of the main window's state.
     */
    dictionaryStartsHidden?: boolean;
    /**
     * V165 PR 4a.9: what Rust answers for the shortcut key's anchor, the monitor at a point, and
     * the dictionary window's outer position and size (physical pixels).
     */
    dictionaryPlacement?: {
      anchor: { x: number; y: number } | null;
      workArea: { x: number; y: number; width: number; height: number };
      outer: { x: number; y: number; width: number; height: number };
    };
    /**
     * v1.8.0 D6: where Rust finds paths. Each key is a path as the config has it; `fileId` is its
     * identity, `relocatedPath` where it is now (a renamed or moved path). `inspect_launch_targets`
     * answers from this (a path not listed: no identity, not moved), and `execute_actions` opens
     * a moved path where it is now and says so in its result.
     */
    launchTargets?: Record<string, { fileId?: string; relocatedPath?: string; guessed?: boolean }>;
    /** v1.8.0 D6: the check after a config change finds nothing; only the launch finds the paths. */
    launchTargetsFoundOnLaunchOnly?: boolean;
  } = {},
): Promise<void> {
  recordQaNetwork(page);

  await page.addInitScript(
    ({ fixture, paths, currentWindowLabel, softwareResetRecovery, options }) => {
      const configStorageKey = "life-launcher-visual-qa-config";
      const cleanStartStorageKey = "life-launcher-visual-qa-clean-start";
      const resetBackupPath = "C:\\PublicDemo\\Backups\\lifelauncher-clean-start.zip";
      const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
      const decodeBase64 = (value: string): ArrayBuffer => {
        const binary = atob(value);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
        return bytes.buffer;
      };
      const parentDirectory = (value: string): string => {
        const separator = Math.max(value.lastIndexOf("\\"), value.lastIndexOf("/"));
        return separator > 0 ? value.slice(0, separator) : value;
      };
      const extensionOf = (value: string): string => {
        const dot = value.lastIndexOf(".");
        return dot >= 0 ? value.slice(dot + 1).toLocaleLowerCase() : "";
      };
      let doNowCandidates = fixture.doNowCandidates;
      // V163-C8: the saved config lives in localStorage so that a second page of the same test
      // (the main window and the Dictionary window) sees one save, like the real config file.
      let currentConfig = (() => {
        try {
          const stored = window.localStorage.getItem(configStorageKey);
          return stored ? (JSON.parse(stored) as typeof fixture.config) : fixture.config;
        } catch {
          return fixture.config;
        }
      })();
      let testProfileInfo = options.testProfile
        ? {
            testProfile: true,
            profilePath: "C:\\PublicDemo\\TestProfile",
            webviewDataDir: "C:\\PublicDemo\\TestProfile\\webview",
          }
        : { testProfile: false, profilePath: null, webviewDataDir: null };
      const persistCurrentConfig = () => {
        window.localStorage.setItem(configStorageKey, JSON.stringify(currentConfig));
      };
      const bookStateStorageKey = "life-launcher-visual-qa-book-state";
      const readBookStates = (): Record<string, Record<string, unknown>> => {
        try {
          return JSON.parse(window.sessionStorage.getItem(bookStateStorageKey) ?? "{}");
        } catch {
          return {};
        }
      };
      const writeBookStates = (states: Record<string, Record<string, unknown>>) => {
        window.sessionStorage.setItem(bookStateStorageKey, JSON.stringify(states));
      };
      type CleanStartState = {
        sessions: typeof fixture.sessionEntries.entries;
        notes: string[];
        notesHistory: typeof fixture.notesHistory;
        backup: null | {
          path: string;
          config: typeof fixture.config;
          sessions: typeof fixture.sessionEntries.entries;
          notes: string[];
          notesHistory: typeof fixture.notesHistory;
        };
      };
      const initialCleanStartState = (): CleanStartState => ({
        sessions: clone(fixture.sessionEntries.entries),
        notes: clone(fixture.todayNotes),
        notesHistory: clone(fixture.notesHistory),
        backup: null,
      });
      const cleanStartState: CleanStartState | null = (() => {
        if (!options.cleanStartReset) return null;
        try {
          const stored = window.sessionStorage.getItem(cleanStartStorageKey);
          return stored ? (JSON.parse(stored) as CleanStartState) : initialCleanStartState();
        } catch {
          return initialCleanStartState();
        }
      })();
      const persistCleanStartState = () => {
        if (!cleanStartState) return;
        window.sessionStorage.setItem(cleanStartStorageKey, JSON.stringify(cleanStartState));
      };
      // V165 PR 2.5: the manual add and the session delete change the list the records read, so a
      // test can see the change without a reload (the fixture object itself is a clone in the page).
      const liveSessions: typeof fixture.sessionEntries.entries = clone(fixture.sessionEntries.entries);
      const sessionRows = () => (cleanStartState ? cleanStartState.sessions : liveSessions);
      const persistSessions = () => {
        if (cleanStartState) persistCleanStartState();
      };
      const dateKeyAt = (isoNow: string, dayStartHour: number) => {
        const offsetMatch = isoNow.match(/([+-])(\d{2}):(\d{2})$/);
        const instant = new Date(isoNow);
        const offsetMinutes = offsetMatch
          ? (offsetMatch[1] === "+" ? 1 : -1) *
            (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]))
          : 0;
        const localAtBoundary = new Date(
          instant.getTime() + offsetMinutes * 60_000 - dayStartHour * 60 * 60_000,
        );
        return localAtBoundary.toISOString().slice(0, 10);
      };
      const freshConfig = () => ({
        $schema: "./config.schema.json",
        version: 3 as const,
        groups: [],
        overlayPages: [],
        dictionaryOrder: [],
        buttons: [],
        projects: [],
        today: {
          date: dateKeyAt(options.cleanStartNow ?? new Date().toISOString(), 4),
          victory: { text: "", done: false },
          items: [],
          candidateExcludedSourceKeys: [],
          selectionMutationTokens: {},
        },
        inbox: [],
        sourceCompletions: [],
        settings: {
          alwaysOnTop: false,
          focusHotkey: "Ctrl+Alt+Space",
          launcherHotkey: "Ctrl+K",
          miniHotkey: null,
          autoStart: false,
          defaultTimerMinutes: 25,
          shortTimerMinutes: 5,
          dayStartHour: 4,
          backupFolder: null,
          backupKeep: 30,
          miniMode: true,
          miniWindowPosition: null,
          restartShortFirst: true,
          instructionFolders: [],
          instructionFolderIdentities: [],
          instructionHotkey: null,
          // P10-11: reset tests assert the normal empty dashboard, not the first-run guide.
          firstRunDoneAt: "2026-08-13T09:30:00+09:00",
        },
      });
      const cleanStartTotalMinutes = () =>
        cleanStartState?.sessions
          .filter((entry) => entry.date === currentConfig.today.date)
          .reduce((total, entry) => total + entry.minutes, 0) ?? fixture.todayMinutes;
      const cleanStartSessionSummary = () => {
        if (!cleanStartState) return fixture.sessionSummary;
        const totals = new Map<
          string,
          { projectId?: string | null; label: string; activeDates: Set<string>; totalMinutes: number }
        >();
        for (const entry of cleanStartState.sessions) {
          const key = entry.projectId ?? `label:${entry.label}`;
          const total = totals.get(key) ?? {
            projectId: entry.projectId,
            label: entry.label,
            activeDates: new Set<string>(),
            totalMinutes: 0,
          };
          total.activeDates.add(entry.date);
          total.totalMinutes += entry.minutes;
          totals.set(key, total);
        }
        const projects = [...totals.values()].map((entry) => ({
          projectId: entry.projectId,
          label: entry.label,
          activeDays: entry.activeDates.size,
          totalMinutes: entry.totalMinutes,
        }));
        const activeDays = new Set(cleanStartState.sessions.map((entry) => entry.date)).size;
        const totalMinutes = cleanStartState.sessions.reduce(
          (total, entry) => total + entry.minutes,
          0,
        );
        return {
          date: currentConfig.today.date,
          todayMinutes: cleanStartTotalMinutes(),
          weekMinutes: totalMinutes,
          activeDays,
          projects,
          allTimeProjects: projects,
          recentSessions: clone(cleanStartState.sessions),
          path: paths.sessions,
        };
      };
      // V165 PR 2.6: the normal (outside clean start) summary now follows the same list the add /
      // edit / delete commands change, so "今日 ○分" and the project totals move with an edit.
      // Only today's slice is known to the fixture, so week and project totals take its delta.
      const liveSessionSummary = () => {
        const base = fixture.sessionSummary;
        const today = currentConfig.today.date;
        const rows = sessionRows();
        const sessionsOnToday = (entries: typeof rows) =>
          entries.filter((entry) => entry.date === today);
        const minutesOf = (entries: typeof rows) =>
          entries.reduce((total, entry) => total + entry.minutes, 0);
        const baseline = fixture.sessionEntries.entries;
        const todayDelta = minutesOf(sessionsOnToday(rows)) - minutesOf(sessionsOnToday(baseline));
        const projectDelta = (projectId?: string | null, label?: string) => {
          const inProject = (entry: (typeof rows)[number]) =>
            projectId ? entry.projectId === projectId : !entry.projectId && entry.label === label;
          return (
            minutesOf(sessionsOnToday(rows).filter(inProject)) -
            minutesOf(sessionsOnToday(baseline).filter(inProject))
          );
        };
        const adjust = (totals: typeof base.projects) =>
          totals.map((project) => ({
            ...project,
            totalMinutes: project.totalMinutes + projectDelta(project.projectId, project.label),
          }));
        return {
          ...base,
          date: today,
          todayMinutes: minutesOf(sessionsOnToday(rows)),
          weekMinutes: base.weekMinutes + todayDelta,
          projects: adjust(base.projects),
          allTimeProjects: adjust(base.allTimeProjects),
          recentSessions: clone(rows),
          path: paths.sessions,
        };
      };
      let callbackId = 1;
      let eventId = 1;
      let executeMode: "success" | "failure" | "delayed" = "success";
      let failWindowHide = false;
      let failSaveConfig = false;
      let failReapplyDashboardSettings = false;
      let failRecordSession = false;
      let failMissingLaunchTargets = false;
      let missingLaunchTargets = clone(
        fixture.missingLaunchTargets ?? {
          missingButtonIds: [],
          missingInstructionProjectIds: [],
        },
      );
      // V165 PR 3.11: the launch request (taken once) and the dictionary's Start menu shortcut.
      let pendingLaunchRequest: string | null = options.launchRequest ?? null;
      let dictionaryShortcut = options.dictionaryShortcut ?? { supported: true, exists: false };
      let dictionaryVisible = false;
      const tracksDictionary = (args: Record<string, unknown>) =>
        options.dictionaryStartsHidden === true && args.label === "dictionary";
      let mainWindowState = {
        visible: true,
        minimized: false,
        focused: true,
        maximized: false,
      };
      // V163-C4: the tests can tell the main window that a Dictionary window exists.
      let dictionaryWindowExists = false;
      let viewerState: { visible: boolean; focused: boolean } | null = null;
      const viewerLabel = "life-launcher-instruction";
      // V163-C5: the tests can make the config save slower to look for frames that flicker.
      let saveConfigDelayMs = 0;
      type InstructionRootChoice = {
        name: string;
        path: string;
        available: boolean;
        readOnly: boolean;
      } | null;
      let instructionRootChoices: InstructionRootChoice[] = [];
      let launcherPickerResult: string | null = null;
      let instructionRootDelayed = false;
      const pendingInstructionRootChoices: Array<(choice: InstructionRootChoice) => void> = [];
      const heldBookPages = new Set<number>();
      const pendingBookPageResolvers = new Map<number, Array<() => void>>();
      const invokeCalls: Array<{ command: string; args: Record<string, unknown> }> = [];
      const callbacks = new Map<number, (event: unknown) => void>();
      const eventListeners = new Map<string, Map<number, number>>();
      const pendingExecuteActions: Array<() => void> = [];
      let currentNotes = cleanStartState ? clone(cleanStartState.notes) : fixture.todayNotes;

      const dispatchEvent = (event: string, payload: unknown = null) => {
        const listeners = eventListeners.get(event);
        if (!listeners) return;
        for (const [listenerId, handlerId] of listeners) {
          callbacks.get(handlerId)?.({ event, id: listenerId, payload });
        }
      };
      const unregisterEventListener = (event: string, listenerId: number) => {
        eventListeners.get(event)?.delete(listenerId);
      };
      const visualQaControl = {
        invokeCalls,
        setTestProfile: (enabled: boolean) => {
          testProfileInfo = enabled
            ? {
                testProfile: true,
                profilePath: "C:\\PublicDemo\\TestProfile",
                webviewDataDir: "C:\\PublicDemo\\TestProfile\\webview",
              }
            : { testProfile: false, profilePath: null, webviewDataDir: null };
        },
        setExecuteMode: (mode: "success" | "failure" | "delayed") => {
          executeMode = mode;
        },
        setWindowHideFailure: (shouldFail: boolean) => {
          failWindowHide = shouldFail;
        },
        setSaveConfigFailure: (shouldFail: boolean) => {
          failSaveConfig = shouldFail;
        },
        setReapplyDashboardSettingsFailure: (shouldFail: boolean) => {
          failReapplyDashboardSettings = shouldFail;
        },
        setRecordSessionFailure: (shouldFail: boolean) => {
          failRecordSession = shouldFail;
        },
        setMissingLaunchTargets: (next: {
          missingButtonIds: string[];
          missingInstructionProjectIds: string[];
        }) => {
          missingLaunchTargets = clone(next);
        },
        setMissingLaunchTargetsFailure: (shouldFail: boolean) => {
          failMissingLaunchTargets = shouldFail;
        },
        setMainWindowState: (state: typeof mainWindowState) => {
          mainWindowState = { ...state };
        },
        setDictionaryWindowExists: (exists: boolean) => {
          dictionaryWindowExists = exists;
        },
        setInstructionWindowState: (state: { visible: boolean; focused: boolean }) => {
          viewerState = state;
        },
        setShortcutCursor: (point: { x: number; y: number }) => {
          if (options.dictionaryPlacement) options.dictionaryPlacement.anchor = point;
        },
        setSaveConfigDelay: (ms: number) => {
          saveConfigDelayMs = ms;
        },
        mainWindowState: () => ({ ...mainWindowState }),
        setInstructionRootChoices: (choices: typeof instructionRootChoices) => {
          instructionRootChoices = [...choices];
        },
        setLauncherPickerResult: (result: string | null) => {
          launcherPickerResult = result;
        },
        setInstructionModifiedAt: (path: string, modifiedAt: number) => {
          const entry = (fixture.instructionExtraEntries ?? []).find(
            (item) => item.path.toLocaleLowerCase() === path.toLocaleLowerCase(),
          );
          if (entry) entry.modifiedAt = modifiedAt;
        },
        setClipCollection: (path: string, patch: Partial<ClipCollectionFixture>) => {
          const collections = fixture.clipCollections ?? {};
          const key = Object.keys(collections).find(
            (item) => item.toLocaleLowerCase() === path.toLocaleLowerCase(),
          );
          if (!key) return;
          collections[key] = { ...collections[key], ...clone(patch) };
        },
        setInstructionRootDelayed: (delayed: boolean) => {
          instructionRootDelayed = delayed;
        },
        resolveInstructionRootChoice: () => {
          pendingInstructionRootChoices.shift()?.(instructionRootChoices.shift() ?? null);
        },
        holdBookPage: (page: number) => {
          heldBookPages.add(page);
        },
        releaseBookPage: (page: number) => {
          heldBookPages.delete(page);
          const waiting = pendingBookPageResolvers.get(page);
          if (waiting) {
            pendingBookPageResolvers.delete(page);
            for (const resolve of waiting) resolve();
          }
        },
        currentConfig: () => currentConfig,
        resolveExecuteActions: () => {
          for (const resolve of pendingExecuteActions.splice(0)) resolve();
        },
        updateConfig: (nextConfig: typeof currentConfig) => {
          currentConfig = nextConfig;
          persistCurrentConfig();
          dispatchEvent("config-changed");
        },
        /** V163-C8: change the stored config without telling this window (another window saved). */
        setConfigSilently: (nextConfig: typeof currentConfig) => {
          currentConfig = nextConfig;
          persistCurrentConfig();
        },
        setDoNowCandidates: (candidates: typeof fixture.doNowCandidates) => {
          doNowCandidates = candidates;
        },
        emit: (event: string, payload: unknown = null) => {
          // v1.8.0 E2 (M-3): like Rust, a launch request is kept until the page takes it, and the
          // event only says that one is waiting.
          if (event === "launch-request" && typeof payload === "string") {
            pendingLaunchRequest = payload;
          }
          dispatchEvent(event, payload);
        },
      };

      Object.defineProperty(globalThis, "isTauri", {
        configurable: true,
        value: true,
      });
      Object.defineProperty(window, "__LIFE_LAUNCHER_VISUAL_QA__", {
        configurable: true,
        value: visualQaControl,
      });
      Object.defineProperty(window, "__TAURI_EVENT_PLUGIN_INTERNALS__", {
        configurable: true,
        value: { unregisterListener: unregisterEventListener },
      });
      Object.defineProperty(window, "__TAURI_INTERNALS__", {
        configurable: true,
        value: {
          metadata: {
            currentWindow: { label: currentWindowLabel },
            currentWebview: { label: currentWindowLabel },
          },
          transformCallback: (callback: (event: unknown) => void) => {
            const id = callbackId++;
            callbacks.set(id, callback);
            return id;
          },
          unregisterCallback: (id: number) => callbacks.delete(id),
          convertFileSrc: (path: string) => {
            const normalized = path.replace(/\\/g, "/");
            const instructionPrefix = "C:/PublicDemo/Instructions/";
            if (!normalized.startsWith(instructionPrefix)) return path;
            const relative = normalized.slice(instructionPrefix.length);
            return "http://asset.localhost/instructions/" + encodeURI(relative);
          },
          invoke: async (command: string, args: Record<string, unknown> = {}) => {
            invokeCalls.push({ command, args });
            switch (command) {
              case "set_display_awake":
                return null;
              case "test_profile_info":
          return testProfileInfo;
        case "load_config":
                {
                  // V163-C8: read the shared store again, like the real app reads the file, so a
                  // second window (the Dictionary) sees what the other window saved.
                  const stored = window.localStorage.getItem(configStorageKey);
                  if (stored) {
                    try {
                      currentConfig = JSON.parse(stored);
                    } catch {
                      // Keep the value this window already has.
                    }
                  }
                }
                if (options.rolloverOnLoadConfig) {
                  const date = new Date();
                  if (date.getHours() < currentConfig.settings.dayStartHour) {
                    date.setDate(date.getDate() - 1);
                  }
                  const dayKey = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
                    .map((part, index) => index === 0 ? String(part) : String(part).padStart(2, "0"))
                    .join("-");
                  if (currentConfig.today.date !== dayKey) {
                    currentConfig = {
                      ...currentConfig,
                      today: {
                        ...currentConfig.today,
                        date: dayKey,
                        items: [],
                        victory: { text: "", done: false },
                        candidateExcludedSourceKeys: [],
                        selectionMutationTokens: {},
                      },
                    };
                    persistCurrentConfig();
                  }
                }
                return {
                  config: currentConfig,
                  path: paths.config,
                  backupPath: "",
                  error: null,
                  backupError: null,
                  changed: false,
                  saveBlocked: options.saveBlocked ?? false,
                };
              case "run_daily_backup":
                if (options.dailyBackupFailure) throw new Error(options.dailyBackupFailure);
                return null;
              case "shortcut_registration_status":
                return {
                  main: Boolean(currentConfig.settings.focusHotkey) && !failReapplyDashboardSettings,
                  launcher: Boolean(currentConfig.settings.launcherHotkey) && !failReapplyDashboardSettings,
                  mini: Boolean(currentConfig.settings.miniHotkey) && !failReapplyDashboardSettings,
                  instruction: Boolean(currentConfig.settings.instructionHotkey) && !failReapplyDashboardSettings,
                };
              case "set_today_retry_pending":
                return;
              case "save_config":
                if (failSaveConfig) throw new Error("Public demo mock: config save failed");
                if (saveConfigDelayMs > 0) {
                  await new Promise((resolve) =>
                    setTimeout(resolve, saveConfigDelayMs), // simulated-latency
                  );
                }
                currentConfig = args.config as typeof currentConfig;
                persistCurrentConfig();
                return { config: currentConfig, path: paths.config };
              case "undo_today_selection": {
                if (failSaveConfig) throw new Error("Public demo mock: config save failed");
                const input = args.input as {
                  operationId: string;
                  dayKey: string;
                  sourceKey: string;
                  item: (typeof currentConfig.today.items)[number] | null;
                  previousSourceKey: string | null;
                  nextSourceKey: string | null;
                  sourceSnapshot: unknown | null;
                  restoreExclusion: boolean;
                };
                if (currentConfig.today.date !== input.dayKey) {
                  throw new Error("日付または今日の枠が変わったため元に戻せません");
                }
                if (
                  currentConfig.today.selectionMutationTokens[input.sourceKey] !==
                  input.operationId
                ) {
                  throw new Error("対象はこの後に変更されたため元に戻せません");
                }
                const currentSource = input.sourceKey.startsWith("project:")
                  ? currentConfig.projects.find(
                      (project) => `project:${project.id}` === input.sourceKey,
                    ) ?? null
                  : input.sourceKey.startsWith("wishlist:")
                    ? currentConfig.inbox.find(
                        (item) => `wishlist:${item.id}` === input.sourceKey,
                      ) ?? null
                    : null;
                if (
                  (input.sourceKey.startsWith("project:") ||
                    input.sourceKey.startsWith("wishlist:")) &&
                  JSON.stringify(currentSource) !== JSON.stringify(input.sourceSnapshot)
                ) {
                  throw new Error("元の次の一手・やりたいことが変更されたため元に戻せません");
                }
                if (
                  currentConfig.today.items.some((item) => item.sourceKey === input.sourceKey)
                ) {
                  throw new Error("対象はすでに今日の3件へ戻っています");
                }
                if (input.item) {
                  if (currentConfig.today.items.length >= 3) {
                    throw new Error("今日の3件が埋まっているため元に戻せません");
                  }
                  const nextIndex = input.nextSourceKey
                    ? currentConfig.today.items.findIndex(
                        (item) => item.sourceKey === input.nextSourceKey,
                      )
                    : -1;
                  const previousIndex = input.previousSourceKey
                    ? currentConfig.today.items.findIndex(
                        (item) => item.sourceKey === input.previousSourceKey,
                      )
                    : -1;
                  const insertionIndex =
                    nextIndex >= 0
                      ? nextIndex
                      : previousIndex >= 0
                        ? previousIndex + 1
                        : currentConfig.today.items.length;
                  currentConfig.today.items.splice(insertionIndex, 0, input.item);
                }
                if (input.restoreExclusion) {
                  currentConfig.today.candidateExcludedSourceKeys =
                    currentConfig.today.candidateExcludedSourceKeys.filter(
                      (key) => key !== input.sourceKey,
                    );
                }
                delete currentConfig.today.selectionMutationTokens[input.sourceKey];
                persistCurrentConfig();
                return { config: currentConfig, path: paths.config };
              }
              case "resolve_drop_item": {
                const input = args.input as {
                  kind: "path" | "url";
                  value: string;
                  suggestedLabel?: string | null;
                };
                const isUrl = input.kind === "url";
                const label =
                  input.suggestedLabel ||
                  (isUrl ? "Dropped bookmark" : input.value.split(/[\\/]/).pop()) ||
                  "Dropped item";
                return {
                  label,
                  group: null,
                  iconSource: isUrl ? null : input.value,
                  action: isUrl
                    ? { type: "open_url", payload: { url: input.value } }
                    : {
                        type: input.value.endsWith("\\") ? "open_folder" : "open_file",
                        payload: { path: input.value },
                      },
                  source: input.value,
                };
              }
              case "choose_launcher_target":
                return launcherPickerResult;
              case "load_today_session_total":
                return {
                  date: currentConfig.today.date,
                  totalMinutes: options.rolloverOnLoadConfig
                    ? (cleanStartState?.sessions ?? fixture.sessionEntries.entries)
                        .filter((entry) => entry.date === currentConfig.today.date)
                        .reduce((sum, entry) => sum + entry.minutes, 0)
                    : cleanStartTotalMinutes(),
                  path: paths.sessions,
                };
              case "record_session": {
                if (failRecordSession) throw new Error("Synthetic Session failure");
                if (cleanStartState) {
                  const session = args.session as {
                    projectId?: string | null;
                    label: string;
                    startedAt: string;
                    minutes: number;
                    note: string;
                  };
                  if (session.minutes > 0) {
                    const id = `clean-start-session-${cleanStartState.sessions.length + 1}`;
                    cleanStartState.sessions.push({
                      rowKey: id,
                      id,
                      date: currentConfig.today.date,
                      projectId: session.projectId,
                      label: session.label,
                      startedAt: session.startedAt,
                      minutes: session.minutes,
                      note: session.note,
                      manual: false,
                    });
                    persistCleanStartState();
                  }
                }
                return {
                  date: currentConfig.today.date,
                  totalMinutes: cleanStartTotalMinutes(),
                  path: paths.sessions,
                };
              }
              case "record_manual_session": {
                const input = args.session as
                  | {
                      projectId?: string | null;
                      label: string;
                      date: string;
                      startedAt: string;
                      minutes: number;
                      note?: string;
                    }
                  | undefined;
                if (input && Number.isFinite(input.minutes)) {
                  const id = `manual-${sessionRows().length + 1}-${input.startedAt}`;
                  sessionRows().push({
                    rowKey: id,
                    id,
                    date: input.date,
                    projectId: input.projectId ?? null,
                    label: input.label,
                    startedAt: input.startedAt,
                    minutes: input.minutes,
                    note: input.note ?? "",
                    manual: true,
                  });
                  persistSessions();
                }
                return cleanStartState ? cleanStartSessionSummary() : liveSessionSummary();
              }
              case "load_do_now_candidates":
                if (options.homeCandidateDelay) {
                  await new Promise((resolve) => setTimeout(resolve, options.homeCandidateDelay)); // simulated-latency
                }
                return {
                  totalMinutes: options.rolloverOnLoadConfig
                    ? (cleanStartState?.sessions ?? fixture.sessionEntries.entries)
                        .filter((entry) => entry.date === currentConfig.today.date)
                        .reduce((sum, entry) => sum + entry.minutes, 0)
                    : cleanStartTotalMinutes(),
                  date: currentConfig.today.date,
                  candidates: cleanStartState
                    ? currentConfig.projects
                        .filter((project) => project.nextStep?.text.trim())
                        .map((project) => ({
                          projectId: project.id,
                          reason: "manualOrder",
                          restartEligible: false,
                        }))
                    : doNowCandidates,
                };
              case "load_next_step_freshness":
                return { staleProjectIds: fixture.staleProjectIds ?? [] };
              case "load_missing_launch_targets":
                if (failMissingLaunchTargets) {
                  throw new Error("Public demo mock: missing launch targets check failed");
                }
                return clone(missingLaunchTargets);
              case "load_today_notes":
                return { date: currentConfig.today.date, items: currentNotes, path: paths.notes };
              case "save_today_notes":
                currentNotes = (
                  (args.input as { items?: string[] } | undefined)?.items ?? []
                ).slice();
                if (cleanStartState) {
                  cleanStartState.notes = [...currentNotes];
                  persistCleanStartState();
                }
                return { date: currentConfig.today.date, items: currentNotes, path: paths.notes };
              case "load_notes_history":
                return {
                  entries: cleanStartState?.notesHistory ?? fixture.notesHistory,
                  path: paths.notes,
                };
              case "save_notes_for_date":
                return { entries: fixture.notesHistory, path: paths.notes };
              case "load_session_summary":
                return cleanStartState ? cleanStartSessionSummary() : liveSessionSummary();
              case "load_session_entries": {
                const filter = args.filter as
                  | { dateScope?: string; projectId?: string | null; query?: string | null }
                  | undefined;
                const query = filter?.query?.trim().toLocaleLowerCase("ja-JP") ?? "";
                const sourceEntries = sessionRows();
                const entries = sourceEntries.filter((entry) => {
                  if (filter?.dateScope === "today" && entry.date !== currentConfig.today.date) {
                    return false;
                  }
                  if (filter?.projectId && entry.projectId !== filter.projectId) return false;
                  if (
                    query &&
                    !`${entry.label} ${entry.note}`.toLocaleLowerCase("ja-JP").includes(query)
                  ) {
                    return false;
                  }
                  return true;
                });
                return {
                  ...fixture.sessionEntries,
                  date: currentConfig.today.date,
                  entries: clone(entries),
                };
              }
              case "update_session_entry": {
                const input = args.input as
                  | {
                      rowKey?: string;
                      projectId?: string | null;
                      label?: string;
                      date?: string;
                      startedAt?: string;
                      minutes?: number;
                      note?: string;
                    }
                  | undefined;
                const rows = sessionRows();
                const index = rows.findIndex((entry) => entry.rowKey === input?.rowKey);
                if (input && index >= 0) {
                  const row = rows[index];
                  rows[index] = {
                    ...row,
                    projectId: "projectId" in input ? (input.projectId ?? null) : row.projectId,
                    label: input.label ?? row.label,
                    date: input.date ?? row.date,
                    startedAt: input.startedAt ?? row.startedAt,
                    minutes:
                      input.minutes !== undefined && Number.isFinite(input.minutes)
                        ? input.minutes
                        : row.minutes,
                    note: input.note ?? row.note,
                  };
                  persistSessions();
                }
                return {
                  ...fixture.sessionEntries,
                  date: currentConfig.today.date,
                  entries: clone(rows),
                };
              }
              case "delete_session_entry": {
                const input = args.input as { rowKey?: string } | undefined;
                const rowKey = input?.rowKey ?? (args as { rowKey?: string }).rowKey;
                const rows = sessionRows();
                const index = rows.findIndex((entry) => entry.rowKey === rowKey);
                if (index >= 0) rows.splice(index, 1);
                persistSessions();
                return {
                  ...fixture.sessionEntries,
                  date: currentConfig.today.date,
                  entries: clone(rows),
                };
              }
              case "load_weekly_review":
                return fixture.weeklyReview;
              case "load_next_step_suggestions":
                return ["資料を1ページ読む"];
              case "list_instruction_roots": {
                const settings = currentConfig.settings;
                const folders = settings.instructionFolders ?? [];
                const roots = folders.map((path) => ({
                  name: path.split(/[\\/]/).filter(Boolean).at(-1) ?? path,
                  path,
                  available: true,
                  readOnly: false,
                }));
                return {
                  roots,
                  hotkeys: [settings.focusHotkey, settings.launcherHotkey, settings.miniHotkey, settings.instructionHotkey],
                };
              }
              case "list_instruction_directory": {
                const path = String(args.path ?? "");
                const folders = currentConfig.settings.instructionFolders ?? [];
                const normalizedPath = path.toLocaleLowerCase();
                if (
                  !folders.some((folder) => {
                    const normalized = folder.toLocaleLowerCase();
                    return (
                      normalized === normalizedPath ||
                      normalizedPath.startsWith(`${normalized}\\`)
                    );
                  })
                ) {
                  return [];
                }
                const extraEntries = (fixture.instructionExtraEntries ?? []).filter(
                  (entry) =>
                    parentDirectory(entry.path).toLocaleLowerCase() === path.toLocaleLowerCase(),
                );
                const isRoot = folders.some(
                  (folder) => folder.toLocaleLowerCase() === normalizedPath,
                );
                const baseEntries = isRoot
                  ? [
                  {
                    name: "guide.md",
                    path: `${path}\\guide.md`,
                    kind: "file",
                    extension: "md",
                    size: 32,
                    modifiedAt: 1,
                    readOnly: false,
                  },
                  {
                    name: "notes.txt",
                    path: `${path}\\notes.txt`,
                    kind: "file",
                    extension: "txt",
                    size: 18,
                    modifiedAt: 2,
                    readOnly: false,
                  },
                  {
                    name: "reference.html",
                    path: `${path}\\reference.html`,
                    kind: "file",
                    extension: "html",
                    size: 64,
                    modifiedAt: 3,
                    readOnly: true,
                  },
                    ]
                  : [];
                return [...baseEntries, ...clone(extraEntries)];
              }
              case "search_instruction_files": {
                const query = String(args.query ?? "").toLocaleLowerCase();
                const root = (currentConfig.settings.instructionFolders ?? [])[0];
                if (!root) return [];
                const base = ["guide.md", "notes.txt", "reference.html"]
                  .filter((name) => name.toLocaleLowerCase().includes(query))
                  .map((name) => ({
                    name,
                    path: `${root}\\${name}`,
                    kind: "file",
                    extension: name.split(".").at(-1),
                    size: 32,
                    modifiedAt: 1,
                    readOnly: name.endsWith(".html"),
                  }));
                const extra = (fixture.instructionExtraEntries ?? []).filter(
                  (entry) =>
                    entry.kind === "file" &&
                    entry.name.toLocaleLowerCase().includes(query),
                );
                return [...base, ...clone(extra)];
              }
              case "read_instruction": {
                const path = String(args.path ?? "");
                if (fixture.instructionBytes?.[path]) {
                  throw new Error("MHTML instruction files must be read as bytes");
                }
                const name = path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
                if (name.toLocaleLowerCase().endsWith(".zip")) {
                  throw new Error("ZIP instruction files are read as a book");
                }
                const html = name.endsWith(".html");
                const content =
                  fixture.instructionDocuments?.[path] ??
                  (html
                    ? "<!doctype html><html><head><style>body{margin:0;background:rgb(232,240,254);font-family:Arial,sans-serif}main{max-width:640px;margin:0 auto;padding:48px}h1{color:rgb(11,87,208)}</style></head><body><main><h1>HTML手順書</h1><p>読み取り専用の参考資料です。</p></main><script>window.__unsafe=true</script></body></html>"
                    : name.endsWith(".md")
                      ? "# Markdown手順書"
                      : "テキスト手順書");
                return {
                  name,
                  path,
                  content,
                  size: content.length,
                  modifiedAt: 1,
                  extension: name.split(".").at(-1),
                  readOnly: html,
                };
              }
              case "read_instruction_info": {
                const path = String(args.path ?? "");
                const name = path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
                const entry = (fixture.instructionExtraEntries ?? []).find(
                  (item) => item.path.toLocaleLowerCase() === path.toLocaleLowerCase(),
                );
                const encoded = fixture.instructionBytes?.[path];
                const extension = extensionOf(name);
                return {
                  name: entry?.name ?? name,
                  path,
                  modifiedAt: fixture.clipCollections?.[path]?.modifiedAt ?? entry?.modifiedAt ?? 1,
                  size: entry?.size ?? (encoded ? decodeBase64(encoded).byteLength : 0),
                  readOnly:
                    entry?.readOnly ??
                    (extension === "html" ||
                      extension === "mhtml" ||
                      extension === "mht" ||
                      extension === "zip"),
                };
              }
              case "rename_instruction_file": {
                const before = String(args.path);
                const entries = fixture.instructionExtraEntries ?? [];
                const target = entries.find(e => e.path === before && e.extension === "clips");
                if (!target) throw new Error("Missing clip collection");
                const name = String(args.newName) + ".clips";
                const after = before.slice(0, -target.name.length) + name;
                if (entries.some(e => e !== target && e.path.toLowerCase() === after.toLowerCase()))
                  throw new Error("同名のクリップ集があります");
                target.name = name;
                target.path = after;
                const files = fixture.clipCollections;
                if (files?.[before] && before !== after) {
                  files[after] = files[before];
                  delete files[before];
                }
                return { oldPath: before, newPath: after };
              }
              case "update_instruction_references":
                return { changed: false, projectNames: [] };
              case "create_clip_collection": {
                const parent = String(args.parent ?? "");
                const name = String(args.name ?? "");
                const path = `${parent}\\${name}.clips`;
                const entries = (fixture.instructionExtraEntries ??= []);
                if (
                  entries.some((item) => item.path.toLocaleLowerCase() === path.toLocaleLowerCase())
                ) {
                  throw new Error("an instruction item with that name already exists");
                }
                const entry = {
                  name: `${name}.clips`,
                  path,
                  kind: "file" as const,
                  extension: "clips",
                  modifiedAt: 1,
                  readOnly: false,
                };
                entries.push(entry);
                (fixture.clipCollections ??= {})[path] = { items: [], modifiedAt: 1 };
                return clone(entry);
              }
              case "read_clip_collection":
              case "edit_clip_collection": {
                const path = String(args.path ?? "");
                const collections = fixture.clipCollections ?? {};
                const key = Object.keys(collections).find(
                  (item) => item.toLocaleLowerCase() === path.toLocaleLowerCase(),
                );
                if (!key) throw new Error("instruction path is not a clip collection");
                const stored = collections[key];
                const items = stored.items ?? [];
                if (command === "edit_clip_collection") {
                  const edit = args.edit as {
                    type: string;
                    id?: string;
                    value?: boolean | string | null;
                    toIndex?: number;
                    expected?: string | null;
                  };
                  const index = items.findIndex((item) => item.id === edit.id);
                  if (edit.type === "autoImport") {
                    stored.autoImport = Boolean(edit.value);
                  } else if (index < 0) {
                    throw new Error("the clip is no longer in the collection");
                  } else if (edit.type === "articleTranslation") {
                    const article = items[index].post?.xArticle;
                    const change = args.edit as Extract<import("../../../src/types").ClipEdit, { type: "articleTranslation" }>;
                    if (!article || article.url !== change.url ||
                      (article.bodySavedAt ?? null) !== change.bodySavedAt ||
                      JSON.stringify(article.translation ?? null) !== JSON.stringify(change.expected)) {
                      throw new Error("article changed");
                    }
                    if (change.value) article.translation = change.value;
                    else delete article.translation;
                  } else if (edit.type === "translation") {
                    const post = items[index].post;
                    if (!post || (post.translation ?? null) !== edit.expected) {
                      throw new Error("translation changed");
                    }
                    if (typeof edit.value === "string") post.translation = edit.value;
                    else delete post.translation;
                  } else if (edit.type === "favorite") {
                    items[index] = { ...items[index], favorite: Boolean(edit.value) };
                  } else if (edit.type === "move") {
                    const [moved] = items.splice(index, 1);
                    items.splice(Math.min(Number(edit.toIndex ?? 0), items.length), 0, moved);
                  } else if (edit.type === "remove") {
                    items.splice(index, 1);
                  } else if (edit.type === "dropVideo") {
                    let dropped = 0;
                    const drop = (post: (typeof items)[number]["post"]) => {
                      for (const media of post?.media ?? []) {
                        if (media.kind !== "photo" && media.file) {
                          delete media.file;
                          dropped += 1;
                        }
                      }
                      if (post?.quoted) drop(post.quoted);
                    };
                    drop(items[index].post);
                    if (dropped === 0) throw new Error("the clip has no saved video");
                  }
                  stored.items = items;
                  stored.modifiedAt = (stored.modifiedAt ?? 1) + 1;
                }
                // v1.8.0 C6: the size the viewer shows (the media of the clips and quoted posts).
                let mediaBytes = 0;
                const count = (post: (typeof items)[number]["post"]) => {
                  if (!post) return;
                  for (const media of [
                    post.author.avatar,
                    ...post.media,
                    post.card?.image,
                    post.xArticle?.cover,
                  ]) {
                    mediaBytes += media?.bytes ?? 0;
                  }
                  count(post.quoted);
                };
                for (const item of items) {
                  count(item.post);
                  mediaBytes += item.article?.image?.bytes ?? 0;
                }
                return {
                  name: key.split(/[\\/]/).filter(Boolean).at(-1) ?? key,
                  path: key,
                  version: 1,
                  autoImport: stored.autoImport ?? false,
                  items: clone(items),
                  mediaBytes,
                  modifiedAt: stored.modifiedAt ?? 1,
                };
              }
              case "copy_clips_for_ai": {
                // v1.8.0 C6: the PDFs are only named here; fixture.clipPdf says what goes wrong.
                const ids = (args.ids as string[] | undefined) ?? [];
                if (fixture.clipPdf === "error") throw new Error("no Japanese font to put in the PDF was found");
                const name = String(args.path ?? "").split(/[\\/]/).filter(Boolean).at(-1) ?? "clips";
                const base = `C:\\PublicDemo\\Temp\\Life Launcher\\clips-pdf\\1\\${name.replace(/\.clips$/i, "")} - ${ids.length}件`;
                const files = fixture.clipPdf === "split" ? [`${base} - 1.pdf`, `${base} - 2.pdf`] : [`${base}.pdf`];
                // v1.8.0 G2: with videos, one handed-over video of 6.8MB is named.
                const videos = args.withVideos ? [`${base} - 動画 1.mp4`] : [];
                const videoBytes = args.withVideos ? 6_800_000 : 0;
                return fixture.clipPdf === "clipboard"
                  ? { files, videos, videoBytes, onClipboard: false, message: "could not put the PDF on the clipboard" }
                  : { files, videos, videoBytes, onClipboard: true };
              }
              case "reveal_clip_pdf":
                return null;
              // v1.8.0 G3: a copy for an AI is there until it is removed.
              case "clip_ai_copy_exists":
                return true;
              case "remove_clip_ai_copy":
                return null;
              // v1.8.1 X1: an X article's body into the clip of that article (as Rust: by the
              // post's ID or the article's ID in the page and post links).
              case "save_clip_x_article": {
                const path = String(args.path ?? "");
                const collections = fixture.clipCollections ?? {};
                const key = Object.keys(collections).find(
                  (item) => item.toLocaleLowerCase() === path.toLocaleLowerCase(),
                );
                if (!key) throw new Error("instruction path is not a clip collection");
                const stored = collections[key];
                const items = (stored.items ??= []);
                const draft = (args.article ?? {}) as {
                  url?: string;
                  postUrl?: string;
                  blocks?: Array<{ kind: string; text: string; src?: string }>;
                };
                const ids = [draft.url ?? "", draft.postUrl ?? ""].flatMap(
                  (link) => link.match(/\d{3,}/g) ?? [],
                );
                const answer = (status: string, extra: Record<string, unknown> = {}) => ({
                  status,
                  ...extra,
                  collection: {
                    name: key.split(/[\\/]/).filter(Boolean).at(-1) ?? key,
                    path: key,
                    version: 1,
                    autoImport: stored.autoImport ?? false,
                    items: clone(items),
                    mediaBytes: 0,
                    modifiedAt: stored.modifiedAt ?? 1,
                  },
                });
                const item = items.find(
                  (entry) =>
                    entry.post &&
                    (ids.includes(entry.post.id) ||
                      ids.some((id) => entry.post?.xArticle?.url.endsWith(`/article/${id}`))),
                );
                if (!item?.post) return answer("notFound");
                let picture = 0;
                const body = (draft.blocks ?? []).flatMap((block) => {
                  if (block.kind !== "image") return block.text ? [{ kind: block.kind, text: block.text }] : [];
                  picture += 1;
                  return [
                    {
                      kind: "image",
                      text: block.text,
                      image: {
                        kind: "photo",
                        file: `${item.id}-a${picture}.png`,
                        width: 0,
                        height: 0,
                        bytes: 100,
                        remoteUrl: block.src ?? "",
                      },
                    },
                  ];
                });
                item.post.xArticle ??= { url: draft.url ?? "", title: "", preview: "" };
                item.post.xArticle.body = body;
                item.post.xArticle.bodySavedAt = "2026-12-12T00:00:00Z";
                stored.modifiedAt = (stored.modifiedAt ?? 1) + 1;
                return answer("updated", { id: item.id });
              }
              // v1.8.1 X2: a long post's whole text into the clip of that post (as Rust).
              case "save_clip_x_post_text": {
                const path = String(args.path ?? "");
                const collections = fixture.clipCollections ?? {};
                const key = Object.keys(collections).find(
                  (item) => item.toLocaleLowerCase() === path.toLocaleLowerCase(),
                );
                if (!key) throw new Error("instruction path is not a clip collection");
                const stored = collections[key];
                const items = (stored.items ??= []);
                const draft = (args.post ?? {}) as {
                  url?: string;
                  segments?: Array<{ kind: string; text: string; url?: string }>;
                };
                const answer = (status: string, extra: Record<string, unknown> = {}) => ({
                  status,
                  ...extra,
                  collection: {
                    name: key.split(/[\\/]/).filter(Boolean).at(-1) ?? key,
                    path: key,
                    version: 1,
                    autoImport: stored.autoImport ?? false,
                    items: clone(items),
                    mediaBytes: 0,
                    modifiedAt: stored.modifiedAt ?? 1,
                  },
                });
                const id = /\/status\/(\d+)/.exec(draft.url ?? "")?.[1];
                const item = items.find((entry) => entry.post && entry.post.id === id);
                if (!item?.post) return answer("notFound");
                const length = (segments: Array<{ text: string }>) =>
                  segments.reduce((total, segment) => total + segment.text.length, 0);
                const segments = (draft.segments ?? []).filter((segment) => segment.text);
                if (!item.post.truncated && length(segments) <= length(item.post.segments)) {
                  return answer("duplicate", {
                    id: item.id,
                    message: "このポストはもう全文を保存しています",
                  });
                }
                item.post.segments = segments as typeof item.post.segments;
                item.post.truncated = false;
                stored.modifiedAt = (stored.modifiedAt ?? 1) + 1;
                return answer("updated", { id: item.id });
              }
              case "import_clip":
              case "save_clip_videos": {
                const path = String(args.path ?? "");
                // v1.8.0 T1: an import that takes a while (on the page's clock).
                if (command === "import_clip" && fixture.clipImportDelayMs) {
                  await new Promise((resolve) => window.setTimeout(resolve, fixture.clipImportDelayMs)); // simulated-latency
                }
                const collections = fixture.clipCollections ?? {};
                const key = Object.keys(collections).find(
                  (item) => item.toLocaleLowerCase() === path.toLocaleLowerCase(),
                );
                if (!key) throw new Error("instruction path is not a clip collection");
                const stored = collections[key];
                const items = (stored.items ??= []);
                const answer = (
                  status: string,
                  extra: Record<string, unknown> = {},
                ): Record<string, unknown> => ({
                  status,
                  ...extra,
                  collection: {
                    name: key.split(/[\\/]/).filter(Boolean).at(-1) ?? key,
                    path: key,
                    version: 1,
                    autoImport: stored.autoImport ?? false,
                    items: clone(items),
                    mediaBytes: 0,
                    modifiedAt: stored.modifiedAt ?? 1,
                  },
                });
                if (command === "save_clip_videos") {
                  const id = String(args.id ?? "");
                  const item = items.find((entry) => entry.id === id);
                  // v1.8.1 X4: an X article's videos too.
                  const body = (item?.post?.xArticle?.body ?? []).flatMap((block) =>
                    block.image ? [block.image] : [],
                  );
                  for (const media of [...(item?.post?.media ?? []), ...body]) {
                    if (media.kind !== "photo" && !media.file) media.file = `${id}-saved.mp4`;
                  }
                  stored.modifiedAt = (stored.modifiedAt ?? 1) + 1;
                  return answer("updated", { id });
                }
                const url = String(args.url ?? "");
                const planned = fixture.clipImports?.[url];
                if (!planned) {
                  return answer("unsupported", { message: "X のポストのリンクを貼ってください" });
                }
                if (planned.status === "unsupported") {
                  return answer("unsupported", { message: planned.message });
                }
                const item = clone(planned.item);
                if (!item) throw new Error("the import fixture has no item");
                const index = items.findIndex((entry) => entry.id === item.id);
                if (index >= 0 && !args.replace) return answer("duplicate", { id: item.id });
                if (index >= 0) {
                  items[index] = { ...item, favorite: items[index].favorite };
                } else {
                  items.unshift(item);
                }
                stored.modifiedAt = (stored.modifiedAt ?? 1) + 1;
                return answer(index >= 0 ? "updated" : planned.status, {
                  id: item.id,
                  message: planned.message,
                  skippedVideoBytes: planned.skippedVideoBytes,
                });
              }
              case "cancel_clip_import":
                return null;
              case "read_link_file": {
                const text = fixture.linkFiles?.[String(args.path ?? "")];
                if (text === undefined) throw new Error("only text files can be read for links");
                return text;
              }
              case "fetch_clip_page":
              case "save_clip_article": {
                const path = String(args.path ?? "");
                const collections = fixture.clipCollections ?? {};
                const key = Object.keys(collections).find(
                  (item) => item.toLocaleLowerCase() === path.toLocaleLowerCase(),
                );
                if (!key) throw new Error("instruction path is not a clip collection");
                const stored = collections[key];
                const items = (stored.items ??= []);
                const url = String(args.url ?? "");
                const canonical = url.replace(/#.*$/, "").replace(/[?&]utm_[^&]*/g, "");
                let hash = 0xcbf29ce484222325n;
                for (const byte of new TextEncoder().encode(canonical)) {
                  hash ^= BigInt(byte);
                  hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
                }
                const id = `web-${hash.toString(16).padStart(16, "0")}`;
                const collection = () => ({
                  name: key.split(/[\\/]/).filter(Boolean).at(-1) ?? key,
                  path: key,
                  version: 1,
                  autoImport: stored.autoImport ?? false,
                  items: clone(items),
                  mediaBytes: 0,
                  modifiedAt: stored.modifiedAt ?? 1,
                });
                const put = (item: Record<string, unknown>) => {
                  const index = items.findIndex((entry) => entry.id === id);
                  if (index >= 0) {
                    items[index] = { ...(item as never), favorite: items[index].favorite };
                  } else {
                    items.unshift(item as never);
                  }
                  stored.modifiedAt = (stored.modifiedAt ?? 1) + 1;
                  return index >= 0;
                };
                const failure = {
                  id,
                  kind: "link",
                  url: canonical,
                  savedAt: "2026-08-13T00:30:00Z",
                  favorite: false,
                  failure: "取り込めませんでした(ログインが必要・削除済み・記事ではないページなどの可能性)",
                };
                if (command === "fetch_clip_page") {
                  if (!args.replace && items.some((entry) => entry.id === id)) {
                    return { status: "duplicate", id, collection: collection() };
                  }
                  const page = fixture.clipPages?.[url];
                  if (!page) {
                    put(failure);
                    return { status: "failed", id, message: "the server answered 404", collection: collection() };
                  }
                  const html =
                    page.htmlBase64 ??
                    btoa(
                      Array.from(new TextEncoder().encode(page.html ?? ""), (byte) =>
                        String.fromCharCode(byte),
                      ).join(""),
                    );
                  return {
                    status: "fetched",
                    id,
                    page: {
                      url: page.finalUrl ?? url,
                      contentType: "text/html",
                      ...(page.charset ? { charset: page.charset } : {}),
                      html,
                    },
                    collection: collection(),
                  };
                }
                const article = args.article as
                  | {
                      title: string;
                      site: string;
                      publishedAt?: string;
                      excerpt: string;
                      paragraphs: string[];
                      imageUrl?: string;
                    }
                  | null;
                if (!article) {
                  put(failure);
                  return { status: "failed", id, collection: collection() };
                }
                const replaced = put({
                  id,
                  kind: "article",
                  url: canonical,
                  savedAt: "2026-08-13T00:30:00Z",
                  favorite: false,
                  article: {
                    title: article.title,
                    site: article.site || new URL(canonical).host,
                    ...(article.publishedAt ? { publishedAt: article.publishedAt } : {}),
                    excerpt: article.excerpt || article.paragraphs[0] || "",
                    paragraphs: article.paragraphs,
                    ...(article.imageUrl
                      ? {
                          image: {
                            kind: "photo",
                            file: `${id}-1.png`,
                            width: 0,
                            height: 0,
                            bytes: 100,
                            remoteUrl: article.imageUrl,
                          },
                        }
                      : {}),
                  },
                });
                return {
                  status: replaced ? "updated" : "added",
                  id,
                  collection: collection(),
                };
              }
              case "open_instruction_book": {
                const path = String(args.path ?? "");
                const book = fixture.instructionBookPages?.[path];
                if (!book || book.pages.length === 0) {
                  throw new Error("この ZIP には開ける画像がありません");
                }
                return {
                  pageCount: book.pages.length,
                  truncated: book.truncated ?? false,
                  skippedCount: book.skippedCount ?? 0,
                };
              }
              case "close_instruction_book":
              case "release_instruction_books":
                return null;
              case "read_instruction_book_page": {
                const path = String(args.path ?? "");
                const index = Number(args.index ?? -1);
                const pageNumber = index + 1;
                if (heldBookPages.has(pageNumber)) {
                  await new Promise<void>((resolve) => {
                    const queue = pendingBookPageResolvers.get(pageNumber) ?? [];
                    queue.push(resolve);
                    pendingBookPageResolvers.set(pageNumber, queue);
                  });
                }
                const encoded = fixture.instructionBookPages?.[path]?.pages[index];
                if (!encoded) throw new Error("page index is out of range");
                const image = new Uint8Array(decodeBase64(encoded));
                const page = new Uint8Array(image.byteLength + 1);
                page[0] = 2;
                page.set(image, 1);
                return page.buffer;
              }
              case "load_instruction_book_state": {
                const path = String(args.path ?? "");
                const stored = readBookStates()[path];
                return {
                  direction: "rtl",
                  spread: true,
                  coverSingle: true,
                  lastPage: 1,
                  zoomPercent: 100,
                  ...fixture.instructionBookState?.[path],
                  ...stored,
                };
              }
              // v1.8.0 T1: saving an instruction (text kept, a newer time returned).
              case "write_instruction": {
                const content = String(args.content ?? "");
                if (fixture.instructionWriteFailure && content.includes(fixture.instructionWriteFailure)) {
                  throw new Error("手順書を保存できません: 書き込めませんでした");
                }
                return { modifiedAt: Number(args.expectedModifiedAt ?? 0) + 1, size: content.length };
              }
              case "save_instruction_book_state": {
                const path = String(args.path ?? "");
                const state = args.state as Record<string, unknown>;
                const states = readBookStates();
                states[path] = { ...state, updatedAt: "2026-11-21T02:00:00.000Z" };
                writeBookStates(states);
                dispatchEvent("instruction-book-state-changed", { path });
                return states[path];
              }
              case "read_instruction_bytes": {
                const path = String(args.path ?? "");
                if ((fixture.instructionTooLargePaths ?? []).includes(path)) {
                  throw new Error("instruction file exceeds the 20 MiB limit");
                }
                const encoded = fixture.instructionBytes?.[path];
                if (!encoded) throw new Error("MHTML fixture is missing");
                return decodeBase64(encoded);
              }
              case "ensure_button_icon_cache": {
                if (!options.iconCache) return null;
                const button = args.button as { id: string };
                return options.iconCache.missing?.includes(button.id)
                  ? null
                  : `C:/PublicDemo/Icons/${button.id}.png`;
              }
              case "select_backup_folder":
                return null;
              case "select_backup_zip":
                return cleanStartState?.backup?.path ?? null;
              case "create_software_reset_backup":
                if (!cleanStartState) return { path: resetBackupPath };
                cleanStartState.backup = {
                  path: resetBackupPath,
                  config: clone(currentConfig),
                  sessions: clone(cleanStartState.sessions),
                  notes: clone(cleanStartState.notes),
                  notesHistory: clone(cleanStartState.notesHistory),
                };
                persistCleanStartState();
                return { path: resetBackupPath };
              case "software_reset":
                if (!cleanStartState) return { restartRequested: true };
                currentConfig = freshConfig();
                currentNotes = [];
                cleanStartState.sessions = [];
                cleanStartState.notes = [];
                cleanStartState.notesHistory = [];
                persistCurrentConfig();
                persistCleanStartState();
                return { restartRequested: true };
              case "restore_backup": {
                if (!cleanStartState?.backup) return null;
                currentConfig = clone(cleanStartState.backup.config);
                currentNotes = clone(cleanStartState.backup.notes);
                cleanStartState.sessions = clone(cleanStartState.backup.sessions);
                cleanStartState.notes = clone(cleanStartState.backup.notes);
                cleanStartState.notesHistory = clone(cleanStartState.backup.notesHistory);
                persistCurrentConfig();
                persistCleanStartState();
                return {
                  config: currentConfig,
                  path: paths.config,
                  backupPath: "",
                  error: null,
                  backupError: null,
                  changed: false,
                  saveBlocked: false,
                };
              }
              case "load_software_reset_recovery": {
                const recovery = softwareResetRecovery;
                softwareResetRecovery = null;
                return recovery;
              }
              case "acknowledge_software_reset_recovery":
              case "prepare_software_reset":
                return null;
              case "choose_instruction_root":
                if (instructionRootDelayed) {
                  return new Promise((resolve) => pendingInstructionRootChoices.push(resolve));
                }
                return instructionRootChoices.shift() ?? null;
              case "inspect_launch_targets": {
                const known = options.launchTargetsFoundOnLaunchOnly
                  ? {}
                  : (options.launchTargets ?? {});
                return (args.paths as string[]).map((path) => ({
                  path,
                  fileId: known[path]?.fileId ?? null,
                  relocatedPath: known[path]?.relocatedPath ?? null,
                  ...(known[path]?.guessed ? { guessed: true } : {}),
                }));
              }
              case "execute_actions": {
                const actions = args.actions as Array<{ type: string; payload?: { path?: string } }>;
                const known = options.launchTargets ?? {};
                const results = (ok: boolean) =>
                  actions.map((action, index) => {
                    const path = action.payload?.path;
                    const moved = path ? known[path] : undefined;
                    // v2.0.1 R1 (H-03): an app or a script found only by a similar name is not run.
                    if (
                      path &&
                      moved?.guessed &&
                      moved.relocatedPath &&
                      (action.type === "open_app" || action.type === "run_script")
                    ) {
                      return {
                        index,
                        actionType: action.type,
                        ok: false,
                        message: "Public demo mock: found only by a similar name",
                        relocatedFrom: path,
                        relocatedPath: moved.relocatedPath,
                        ...(moved.fileId ? { fileId: moved.fileId } : {}),
                        needsConfirmation: true,
                      };
                    }
                    return {
                      index,
                      actionType: action.type,
                      ok,
                      message: ok
                        ? "Public demo mock: action not executed"
                        : "Public demo mock: action failed",
                      ...(ok && path && moved?.relocatedPath
                        ? {
                            relocatedFrom: path,
                            relocatedPath: moved.relocatedPath,
                            ...(moved.fileId ? { fileId: moved.fileId } : {}),
                          }
                        : {}),
                    };
                  });
                if (executeMode === "failure") return results(false);
                if (executeMode === "delayed") {
                  return new Promise((resolve) => {
                    pendingExecuteActions.push(() => resolve(results(true)));
                  });
                }
                return results(true);
              }
              case "open_config_backups":
              case "open_data_folder":
              case "open_instruction_in_default_editor":
              case "open_instruction_folder":
              case "reveal_instruction_in_explorer":
              case "reveal_launcher_item":
                return "Public demo mock: native action not executed";
              case "plugin:window|get_all_windows":
                return [
                  currentWindowLabel,
                  ...(dictionaryWindowExists ? ["dictionary"] : []),
                  ...(viewerState ? [viewerLabel] : []),
                ];
              case "plugin:event|listen": {
                const event = String(args.event);
                const listenerId = eventId++;
                const listeners = eventListeners.get(event) ?? new Map<number, number>();
                listeners.set(listenerId, Number(args.handler));
                eventListeners.set(event, listeners);
                return listenerId;
              }
              case "plugin:event|unlisten":
                unregisterEventListener(String(args.event), Number(args.eventId));
                return null;
              case "plugin:event|emit":
                dispatchEvent(String(args.event), args.payload);
                return null;
              case "plugin:event|emit_to": {
                // V163-C8: like Tauri, a targeted event only reaches the window it names.
                const target = args.target as string | { label?: string } | null;
                const label = typeof target === "string" ? target : (target?.label ?? "");
                if (label && label !== currentWindowLabel) return null;
                dispatchEvent(String(args.event), args.payload);
                return null;
              }
              case "plugin:window|set_skip_taskbar":
              case "plugin:window|set_focusable":
              case "plugin:window|set_always_on_top":
                return null;
              case "plugin:window|is_visible":
                if (viewerState && args.label === viewerLabel) return viewerState.visible;
                if (tracksDictionary(args)) return dictionaryVisible;
                return mainWindowState.visible;
              case "plugin:window|is_minimized":
                return mainWindowState.minimized;
              case "plugin:window|is_focused":
                if (viewerState && args.label === viewerLabel) return viewerState.focused;
                return mainWindowState.focused;
              case "plugin:window|is_maximized":
                return mainWindowState.maximized === true;
              case "plugin:window|minimize":
                mainWindowState = { ...mainWindowState, minimized: true };
                return null;
              case "plugin:window|toggle_maximize":
              case "plugin:window|internal-toggle-maximize":
                mainWindowState = { ...mainWindowState, maximized: !mainWindowState.maximized };
                return null;
              case "plugin:window|close":
                if (viewerState && args.label === viewerLabel) return null;
                mainWindowState = {
                  visible: false,
                  minimized: false,
                  focused: false,
                  maximized: false,
                };
                return null;
              case "plugin:window|show":
              case "plugin:window|set_focus":
              case "plugin:webview|set_focus":
              case "reapply_dashboard_settings":
                if (command === "plugin:window|show" && tracksDictionary(args)) {
                  dictionaryVisible = true;
                }
                if (failReapplyDashboardSettings) {
                  throw new Error("failed to register shortcut: HotKey already registered");
                }
                return null;
              case "suspend_dashboard_shortcuts":
              case "resume_dashboard_shortcuts":
                return null;
              case "focus_dashboard_window":
                mainWindowState = {
                  visible: true,
                  minimized: false,
                  focused: true,
                  maximized: false,
                };
                return null;
              case "take_launch_request": {
                const request = pendingLaunchRequest;
                pendingLaunchRequest = null;
                return request;
              }
              case "dictionary_shortcut_status":
                return {
                  supported: dictionaryShortcut.supported,
                  exists: dictionaryShortcut.exists,
                };
              case "create_dictionary_shortcut":
                if (dictionaryShortcut.failCreate) throw new Error(dictionaryShortcut.failCreate);
                dictionaryShortcut = { ...dictionaryShortcut, exists: true };
                return null;
              case "enable_main_shell_drop":
              case "delete_button_icon_cache":
              case "backup_config_before_instruction_change":
                return null;
              case "plugin:window|hide":
                if (failWindowHide) throw new Error("Public demo mock: window hide failed");
                if (tracksDictionary(args)) dictionaryVisible = false;
                return null;
              case "dictionary_shortcut_anchor":
                return options.dictionaryPlacement?.anchor ?? null;
              case "plugin:window|monitor_from_point": {
                const area = options.dictionaryPlacement?.workArea;
                if (!area) return null;
                return {
                  name: "mock",
                  scaleFactor: 1,
                  position: { x: area.x, y: area.y },
                  size: { width: area.width, height: area.height },
                  workArea: {
                    position: { x: area.x, y: area.y },
                    size: { width: area.width, height: area.height },
                  },
                };
              }
              case "plugin:window|outer_position": {
                const outer = options.dictionaryPlacement?.outer;
                return outer && (args.label === "dictionary" || args.label === viewerLabel)
                  ? { x: outer.x, y: outer.y }
                  : null;
              }
              case "plugin:window|outer_size": {
                const outer = options.dictionaryPlacement?.outer;
                return outer && (args.label === "dictionary" || args.label === viewerLabel)
                  ? { width: outer.width, height: outer.height }
                  : null;
              }
              case "plugin:window|available_monitors":
                return [];
              case "plugin:window|primary_monitor":
              case "plugin:window|current_monitor":
                return null;
              default:
                return null;
            }
          },
        },
      });
    },
    { fixture, paths: TEST_PATHS, currentWindowLabel, softwareResetRecovery, options },
  );
}
