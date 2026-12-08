import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { Dispatch, DragEvent, KeyboardEvent, MouseEvent, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BUTTON_GROUP, OVERLAY_PAGE_NAME_MAX_CHARS } from "../../constants";
import { moveIdToSlot, normalizedDictionaryOrder, replaceVisibleOrder } from "./dictionaryTileReorder";
import { canRevealLauncherButton } from "../../launcherReveal";
import {
  getButtonsForOverlayPage,
  OVERLAY_UNCLASSIFIED_PAGE_KEY,
  overlayCustomPageKey,
  overlayPageIdFromKey,
} from "../../overlayPages";
import {
  deleteButtonIconCache,
  enableMainShellDrop,
  revealLauncherItem,
  resolveDropItem,
  saveConfigAndNotifyDashboard,
} from "../../tauri";
import type {
  AppConfig,
  DropButtonDraft,
  DropResolveInput,
  LauncherAction,
  LauncherButton,
  OverlayPage,
  ProjectColorId,
} from "../../types";
import type { MainShellDropEvent } from "../../app/dashboardTypes";
import type { ConfirmDialogRequest } from "../ConfirmDialog";
import type { GroupMode } from "../GroupModeField";

type ActionDraft = LauncherAction & { draftId: string };
type ButtonDraft = {
  id: string;
  label: string;
  groupMode: GroupMode;
  existingGroup: string;
  newGroup: string;
  showInSidebar: boolean;
  showInOverlay: boolean;
  overlayPageId: string | null;
  aliasesInput: string;
  description: string;
  actions: ActionDraft[];
};
type PageDraft = {
  mode: "add" | "rename";
  pageId?: string;
  name: string;
  assignToButton?: boolean;
};
type Menu =
  | { kind: "button"; button: LauncherButton; x: number; y: number; opener: HTMLElement }
  | { kind: "page"; page: OverlayPage; x: number; y: number; opener: HTMLElement }
  // V165 PR 4a.5: the fixed tabs ("すべて" / "未分類") offer only their color.
  | {
      kind: "fixedPage";
      fixedPageKey: "all" | "unclassified";
      colorId: ProjectColorId | null;
      x: number;
      y: number;
      opener: HTMLElement;
    };
type Input = {
  config: AppConfig | null;
  setConfig: Dispatch<SetStateAction<AppConfig | null>>;
  selectedPageKey: string;
  searchActive: boolean;
  selectPage: (key: string) => void;
  /** V165 PR 3.12: a dropped item was registered (or already there): select and show it. */
  showRegisteredButton: (buttonId: string) => void;
};
const PAGE_DRAG_TYPE = "application/x-life-launcher-dictionary-page";
const STATUS_DISPLAY_MS = 3000;
const id = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const groupOf = (button: LauncherButton) => button.group?.trim() || DEFAULT_BUTTON_GROUP;
export const valueOf = (action: LauncherAction) =>
  action.type === "open_url"
    ? action.payload.url
    : action.type === "open_shell_special"
      ? "ごみ箱"
      : action.payload.path;
const toDraft = (action: LauncherAction) => ({ ...action, draftId: id() }) as ActionDraft;
const stripDraft = (action: ActionDraft) => {
  const next = { ...action };
  delete (next as Partial<ActionDraft>).draftId;
  return next as LauncherAction;
};
export function makeAction(type: LauncherAction["type"], value = ""): ActionDraft {
  if (type === "open_url") return { draftId: id(), type, payload: { url: value } };
  if (type === "open_shell_special")
    return { draftId: id(), type, payload: { item: "recycle_bin" } };
  return { draftId: id(), type, payload: { path: value } };
}
export function setValue(action: ActionDraft, value: string): ActionDraft {
  if (action.type === "open_url") return { ...action, payload: { url: value } };
  if (action.type === "open_shell_special") return action;
  return { ...action, payload: { ...action.payload, path: value } };
}
function iconFor(action: LauncherAction) {
  return action.type === "open_app"
    ? "▣"
    : action.type === "open_folder"
      ? "□"
      : action.type === "open_url"
        ? "↗"
        : action.type === "run_script"
          ? ">"
          : action.type === "open_shell_special"
            ? "♻"
            : "◇";
}
function groupsOf(config: AppConfig) {
  const seen = new Set<string>();
  const values: string[] = [];
  const add = (value?: string | null) => {
    const clean = value?.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      values.push(clean);
    }
  };
  config.groups.forEach(add);
  config.buttons.forEach((button) => add(groupOf(button)));
  add(DEFAULT_BUTTON_GROUP);
  return values;
}
function buttonId(label: string, buttons: LauncherButton[]) {
  const base =
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "button";
  const ids = new Set(buttons.map((button) => button.id));
  let next = base;
  let suffix = 2;
  while (ids.has(next)) next = `${base}-${suffix++}`;
  return next;
}
function aliases(input: string) {
  const result: string[] = [];
  input
    .split(/[,\n]/)
    .map((item) => item.trim())
    .forEach((item) => {
      if (item && !result.includes(item) && result.length < 20) result.push(item);
    });
  return result;
}
function firstUrl(text: string) {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("#") && /^https?:\/\//i.test(line)) ?? null
  );
}

export function useDictionaryFeatureParity({
  config,
  setConfig,
  selectedPageKey,
  searchActive,
  selectPage,
  showRegisteredButton,
}: Input) {
  const [dragActive, setDragActive] = useState(false);
  const [pageDraft, setPageDraft] = useState<PageDraft | null>(null);
  const [buttonDraft, setButtonDraft] = useState<ButtonDraft | null>(null);
  const [buttonInitialDraft, setButtonInitialDraft] = useState<ButtonDraft | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmDialogRequest | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [reorderAnnouncement, setReorderAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pageDragId, setPageDragId] = useState<string | null>(null);
  const saving = useRef(false);
  const statusTimer = useRef<number | null>(null);
  const pageMoveQueue = useRef<Promise<void>>(Promise.resolve());
  const pages = useMemo(() => config?.overlayPages ?? [], [config?.overlayPages]);
  const groups = useMemo(() => (config ? groupsOf(config) : []), [config]);
  const configRef = useRef(config);
  const selectedPageKeyRef = useRef(selectedPageKey);
  const searchActiveRef = useRef(searchActive);
  const recentDropRef = useRef<{ key: string; at: number } | null>(null);
  configRef.current = config;
  selectedPageKeyRef.current = selectedPageKey;
  searchActiveRef.current = searchActive;
  const showStatus = useCallback((message: string | null) => {
    if (statusTimer.current !== null) {
      window.clearTimeout(statusTimer.current);
      statusTimer.current = null;
    }
    setStatus(message);
    if (message) {
      statusTimer.current = window.setTimeout(() => {
        setStatus(null);
        statusTimer.current = null;
      }, STATUS_DISPLAY_MS);
    }
  }, []);
  useEffect(
    () => () => {
      if (statusTimer.current !== null) window.clearTimeout(statusTimer.current);
    },
    [],
  );
  const persist = useCallback(
    async (
      next: AppConfig,
      message: string | null,
      afterSave?: () => Promise<void>,
      throwOnFailure = false,
    ) => {
      if (saving.current) return false;
      saving.current = true;
      setError(null);
      try {
        const response = await saveConfigAndNotifyDashboard(next);
        await afterSave?.();
        configRef.current = response.config;
        setConfig(response.config);
        showStatus(message);
        return true;
      } catch (cause) {
        const failure = `保存できません: ${cause instanceof Error ? cause.message : String(cause)}`;
        setError(failure);
        if (throwOnFailure) throw new Error(failure, { cause });
        return false;
      } finally {
        saving.current = false;
      }
    },
    [setConfig, showStatus],
  );
  const reorderVisibleButtons = useCallback(
    async (input: {
      pageKey: string;
      sourceId: string;
      beforeIds: string[];
      afterIds: string[];
    }) => {
      const latest = configRef.current;
      if (!latest || saving.current) return false;
      const latestIds = getButtonsForOverlayPage(
        latest.buttons,
        input.pageKey,
        latest.overlayPages ?? [],
        latest.dictionaryOrder,
      ).map((button) => button.id);
      if (
        !latestIds.includes(input.sourceId) ||
        latestIds.length !== input.beforeIds.length ||
        latestIds.some((id, index) => id !== input.beforeIds[index])
      ) {
        setError("辞書が更新されたため、並び替えを取り消しました。もう一度お試しください。");
        return false;
      }
      const currentOrder = normalizedDictionaryOrder(latest.buttons, latest.dictionaryOrder);
      const nextOrder = replaceVisibleOrder(currentOrder, input.beforeIds, input.afterIds);
      if (
        nextOrder.length !== currentOrder.length ||
        nextOrder.every((id, index) => id === currentOrder[index])
      ) {
        return false;
      }
      return persist({ ...latest, dictionaryOrder: nextOrder }, null);
    },
    [persist],
  );
  const visibleButtonIds = useCallback(() => {
    const latest = configRef.current;
    if (!latest || searchActiveRef.current) return [];
    return getButtonsForOverlayPage(
      latest.buttons,
      selectedPageKeyRef.current,
      latest.overlayPages ?? [],
      latest.dictionaryOrder,
    ).map((button) => button.id);
  }, []);
  const canMoveButton = useCallback(
    (buttonId: string, offset: -1 | 1) => {
      const ids = visibleButtonIds();
      const index = ids.indexOf(buttonId);
      return index >= 0 && index + offset >= 0 && index + offset < ids.length;
    },
    [visibleButtonIds],
  );
  const moveButton = useCallback(
    async (button: LauncherButton, offset: -1 | 1, opener: HTMLElement) => {
      setMenu(null);
      const beforeIds = visibleButtonIds();
      const index = beforeIds.indexOf(button.id);
      const targetIndex = index + offset;
      if (index < 0 || targetIndex < 0 || targetIndex >= beforeIds.length) {
        window.requestAnimationFrame(() => opener.focus());
        return false;
      }
      const afterIds = moveIdToSlot(beforeIds, button.id, targetIndex);
      const message = `${button.label}を${targetIndex + 1}番目へ移動しました`;
      setReorderAnnouncement("");
      try {
        const saved = await reorderVisibleButtons({
          pageKey: selectedPageKeyRef.current,
          sourceId: button.id,
          beforeIds,
          afterIds,
        });
        if (saved) {
          window.requestAnimationFrame(() => setReorderAnnouncement(message));
        }
        return saved;
      } finally {
        window.requestAnimationFrame(() => {
          if (opener.isConnected) opener.focus();
        });
      }
    },
    [reorderVisibleButtons, visibleButtonIds],
  );
  const addButtonToSidebar = useCallback(
    async (buttonId: string) => {
      setMenu(null);
      const current = configRef.current;
      const button = current?.buttons.find((item) => item.id === buttonId);
      if (!current || !button || button.showInSidebar !== false) return false;
      const page = current.overlayPages?.find((item) => item.id === button.overlayPageId);
      const group = page?.name.trim() || DEFAULT_BUTTON_GROUP;
      const groups =
        group !== DEFAULT_BUTTON_GROUP && !current.groups.includes(group)
          ? [...current.groups, group]
          : current.groups;
      return persist(
        {
          ...current,
          groups,
          buttons: current.buttons.map((item) =>
            item.id === buttonId
              ? {
                  ...item,
                  showInSidebar: true,
                  group: group === DEFAULT_BUTTON_GROUP ? undefined : group,
                }
              : item,
          ),
        },
        `${button.label} をサイドバーに移動しました`,
      );
    },
    [persist],
  );
  const moveButtonToPage = useCallback(
    async (buttonId: string, pageId: string | null) => {
      const current = configRef.current;
      if (pageId && !current?.overlayPages?.some((page) => page.id === pageId)) return false;
      const button = current?.buttons.find((item) => item.id === buttonId);
      if (!current || !button || (button.overlayPageId ?? null) === pageId) return false;
      return persist(
        {
          ...current,
          buttons: current.buttons.map((item) => {
            if (item.id !== buttonId) return item;
            if (pageId) return { ...item, overlayPageId: pageId };
            const next = { ...item };
            delete next.overlayPageId;
            return next;
          }),
        },
        `${button.label} の辞書グループを移動しました`,
      );
    },
    [persist],
  );
  const currentDropPage = useCallback(() => {
    if (searchActiveRef.current) return null;
    const current = configRef.current;
    const pageId = overlayPageIdFromKey(selectedPageKeyRef.current);
    return pageId && current?.overlayPages?.some((page) => page.id === pageId) ? pageId : null;
  }, []);
  const claimDrop = useCallback((key: string) => {
    const now = Date.now();
    const previous = recentDropRef.current;
    if (previous?.key === key && now - previous.at < 1000) return false;
    recentDropRef.current = { key, at: now };
    return true;
  }, []);
  // V165 PR 3.12: a drop registers at once, in the dictionary only (not the sidebar), on the page
  // that is open (「未分類」 from 「すべて」 or a search). No dialog and no "registered" line: the
  // new tile is selected and scrolled into view. The name can be changed later with 編集.
  const registerDropped = useCallback(
    async (draft: DropButtonDraft) => {
      const current = configRef.current;
      if (!current) return;
      const sameTarget = current.buttons.find((button) => {
        const only = button.actions[0];
        return (
          button.showInOverlay !== false &&
          button.actions.length === 1 &&
          only !== undefined &&
          only.type === draft.action.type &&
          valueOf(only).trim().toLocaleLowerCase() ===
            valueOf(draft.action).trim().toLocaleLowerCase()
        );
      });
      if (sameTarget) {
        showRegisteredButton(sameTarget.id);
        showStatus(`「${sameTarget.label}」はもう辞書にあります`);
        return;
      }
      const label = draft.label.trim() || "名前のない項目";
      const group = draft.group?.trim() || groupsOf(current)[0] || DEFAULT_BUTTON_GROUP;
      const pageId = currentDropPage();
      const button: LauncherButton = {
        id: buttonId(label, current.buttons),
        label,
        icon: iconFor(draft.action),
        iconSource: draft.iconSource ?? undefined,
        group: group !== DEFAULT_BUTTON_GROUP ? group : undefined,
        showInSidebar: false,
        showInOverlay: true,
        overlayPageId: pageId ?? undefined,
        aliases: [],
        actions: [draft.action],
      };
      const nextGroups =
        group !== DEFAULT_BUTTON_GROUP && !current.groups.includes(group)
          ? [...current.groups, group]
          : current.groups;
      if (
        await persist(
          { ...current, groups: nextGroups, buttons: [...current.buttons, button] },
          null,
        )
      )
        showRegisteredButton(button.id);
    },
    [currentDropPage, persist, showRegisteredButton, showStatus],
  );
  const openDrop = useCallback(
    async (input: DropResolveInput, suggestedLabel?: string | null) => {
      const current = configRef.current;
      const key = `${input.kind}:${input.value.trim().toLocaleLowerCase()}`;
      if (!current || !claimDrop(key)) return;
      setError(null);
      try {
        const draft = await resolveDropItem(
          input.kind === "url" ? { ...input, suggestedLabel } : input,
        );
        await registerDropped(draft);
      } catch (cause) {
        setError(`登録できません: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    },
    [claimDrop, registerDropped],
  );
  const droppedPaths = useCallback(
    (paths: string[]) => {
      setDragActive(false);
      if (paths[0]) void openDrop({ kind: "path", value: paths[0] });
    },
    [openDrop],
  );
  const recycleBin = useCallback(() => {
    if (!configRef.current || !claimDrop("shell:recycle_bin")) return;
    setError(null);
    void registerDropped({
      label: "ごみ箱",
      group: null,
      iconSource: null,
      action: { type: "open_shell_special", payload: { item: "recycle_bin" } },
      source: "Windowsデスクトップのごみ箱",
    }).catch((cause) =>
      setError(`登録できません: ${cause instanceof Error ? cause.message : String(cause)}`),
    );
  }, [claimDrop, registerDropped]);
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    listen<MainShellDropEvent>("main-shell-drop-result", (event) => {
      const payload = event.payload;
      if (!alive || payload.windowLabel !== "dictionary") return;
      // V165 PR 4a.4: only a real drop registers. `dragOver` used to fall into the old catch-all
      // `else` and registered the file on every move over the window (the "already in the
      // dictionary" line while the mouse was still dragging).
      if (payload.stage === "error") {
        setDragActive(false);
        setError(`D&Dを初期化できません: ${payload.message}`);
      } else if (payload.stage === "dragEnter" || payload.stage === "dragOver") {
        setDragActive(true);
      } else if (payload.stage === "dragLeave") {
        setDragActive(false);
      } else if (payload.stage === "drop") {
        setDragActive(false);
        if (payload.paths.length) droppedPaths(payload.paths);
        else if (payload.url) void openDrop({ kind: "url", value: payload.url }, payload.label);
        else if (payload.shellSpecial === "recycle_bin") recycleBin();
      }
    })
      .then((dispose) => {
        if (!alive) return dispose();
        unlisten = dispose;
        void enableMainShellDrop().catch((cause) =>
          setError(
            `D&Dを初期化できません: ${cause instanceof Error ? cause.message : String(cause)}`,
          ),
        );
      })
      .catch((cause) =>
        setError(
          `D&Dを初期化できません: ${cause instanceof Error ? cause.message : String(cause)}`,
        ),
      );
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [droppedPaths, openDrop, recycleBin]);
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") setDragActive(true);
        else if (event.payload.type === "leave") setDragActive(false);
        else if (event.payload.type === "drop") droppedPaths(event.payload.paths);
      })
      .then((dispose) => (alive ? (unlisten = dispose) : dispose()))
      .catch(() => undefined);
    return () => {
      alive = false;
      unlisten?.();
    };
  }, [droppedPaths]);
  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return;
    event.preventDefault();
    setDragActive(true);
  };
  const onDrop = (event: DragEvent<HTMLElement>) => {
    if (event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    const url = firstUrl(
      event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain"),
    );
    if (url) void openDrop({ kind: "url", value: url });
  };
  const pageError = (name: string, pageId?: string) => {
    const clean = name.trim();
    if (!clean) return "ページ名を入力してください";
    if (clean.length > OVERLAY_PAGE_NAME_MAX_CHARS)
      return `ページ名は${OVERLAY_PAGE_NAME_MAX_CHARS}文字以内で入力してください`;
    if (["すべて", "未分類"].includes(clean)) return `${clean} は固定ページ名です`;
    return pages.some(
      (page) => page.id !== pageId && page.name.toLowerCase() === clean.toLowerCase(),
    )
      ? `${clean} はすでにあります`
      : null;
  };
  const savePage = async () => {
    if (!config || !pageDraft) return;
    const name = pageDraft.name.trim();
    const invalid = pageError(name, pageDraft.pageId);
    if (invalid) return setError(invalid);
    if (pageDraft.mode === "add") {
      const existing = new Set(pages.map((page) => page.id));
      let pageId = `overlay-page-${id()}`;
      while (existing.has(pageId)) pageId = `overlay-page-${id()}`;
      if (
        await persist(
          { ...config, overlayPages: [...pages, { id: pageId, name }] },
          `${name} を追加しました`,
        )
      ) {
        setPageDraft(null);
        selectPage(overlayCustomPageKey(pageId));
        if (pageDraft.assignToButton)
          setButtonDraft((draft) => (draft ? { ...draft, overlayPageId: pageId } : draft));
      }
    } else if (
      pageDraft.pageId &&
      (await persist(
        {
          ...config,
          overlayPages: pages.map((page) =>
            page.id === pageDraft.pageId ? { ...page, name } : page,
          ),
        },
        `${name} に変更しました`,
      ))
    )
      setPageDraft(null);
  };
  const movePage = async (pageId: string, offset: -1 | 1) => {
    if (!config) return;
    const from = pages.findIndex((page) => page.id === pageId);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= pages.length) return;
    const next = [...pages];
    const [page] = next.splice(from, 1);
    if (!page) return;
    next.splice(to, 0, page);
    await persist({ ...config, overlayPages: next }, null);
  };
  // V165 PR 4a.4: the color of one custom tab, saved at once from its context menu (no dialog and
  // no "saved" line: the tab shows the new color). A failed save keeps the old color and shows the
  // error, because `persist` leaves the config untouched.
  const setPageColor = async (page: OverlayPage, colorId: ProjectColorId | null) => {
    const current = configRef.current;
    if (!current) return false;
    if ((page.colorId ?? null) === colorId) return true;
    return persist(
      {
        ...current,
        overlayPages: (current.overlayPages ?? []).map((item) => {
          if (item.id !== page.id) return item;
          const nextPage = { ...item };
          if (colorId) nextPage.colorId = colorId;
          else delete nextPage.colorId;
          return nextPage;
        }),
      },
      null,
    );
  };
  // V165 PR 4a.5: the two fixed tabs get their color from their own block, so a config that never
  // had one is written without the key at all.
  const setFixedPageColor = async (
    key: "all" | "unclassified",
    colorId: ProjectColorId | null,
  ) => {
    const current = configRef.current;
    if (!current) return false;
    const colors = current.overlayFixedPageColors ?? {};
    if ((colors[key] ?? null) === colorId) return true;
    const nextColors = { ...colors };
    if (colorId) nextColors[key] = colorId;
    else delete nextColors[key];
    return persist(
      {
        ...current,
        overlayFixedPageColors:
          nextColors.all || nextColors.unclassified ? nextColors : undefined,
      },
      null,
    );
  };
  const movePageTo = (pageId: string, targetId: string, after: boolean) => {
    const operation = pageMoveQueue.current.then(async () => {
      const latest = configRef.current;
      if (!latest || pageId === targetId) return;
      const next = [...(latest.overlayPages ?? [])];
      const from = next.findIndex((page) => page.id === pageId);
      if (from < 0) return;
      const [page] = next.splice(from, 1);
      const target = next.findIndex((item) => item.id === targetId);
      if (!page || target < 0) return;
      next.splice(target + (after ? 1 : 0), 0, page);
      await persist({ ...latest, overlayPages: next }, null);
    });
    pageMoveQueue.current = operation.catch(() => undefined);
    return operation;
  };
  const deletePage = (page: OverlayPage) => {
    setMenu(null);
    const affected =
      config?.buttons.filter((button) => button.overlayPageId === page.id).length ?? 0;
    setConfirmation({
      title: "辞書ページを削除しますか？",
      subject: `「${page.name}」`,
      message: `${affected}件は「未分類」へ移動します。ボタン自体は削除されません。`,
      confirmLabel: "ページを削除",
      tone: "danger",
      onConfirm: async () => {
        const latest = configRef.current;
        if (!latest) return false;
        const deletingSelectedPage = selectedPageKeyRef.current === overlayCustomPageKey(page.id);
        const saved = await persist(
          {
            ...latest,
            overlayPages: (latest.overlayPages ?? []).filter((item) => item.id !== page.id),
            buttons: latest.buttons.map((button) =>
              button.overlayPageId === page.id ? { ...button, overlayPageId: undefined } : button,
            ),
          },
          // V165 PR 3.12: no "deleted" line; the tab is gone, which says it.
          null,
          undefined,
          true,
        );
        if (saved && deletingSelectedPage) selectPage(OVERLAY_UNCLASSIFIED_PAGE_KEY);
        return saved;
      },
    });
  };
  const editButton = (button: LauncherButton) => {
    setMenu(null);
    const group = groupOf(button);
    const draft = {
      id: button.id,
      label: button.label,
      groupMode: "existing" as const,
      existingGroup: group,
      newGroup: "",
      showInSidebar: button.showInSidebar !== false,
      showInOverlay: button.showInOverlay !== false,
      overlayPageId: pages.some((page) => page.id === button.overlayPageId)
        ? (button.overlayPageId ?? null)
        : null,
      aliasesInput: button.aliases?.join(", ") ?? "",
      description: button.description ?? "",
      actions: button.actions.map(toDraft),
    };
    setButtonDraft(draft);
    setButtonInitialDraft(draft);
  };
  const saveButton = async () => {
    if (!config || !buttonDraft) return;
    const label = buttonDraft.label.trim();
    if (!label) return setError("ラベルを入力してください");
    const actions = buttonDraft.actions.map(stripDraft);
    if (!actions.length || actions.some((action) => !valueOf(action).trim()))
      return setError("実行アクションと内容を入力してください");
    const original = config.buttons.find((button) => button.id === buttonDraft.id);
    const changed = JSON.stringify(original?.actions ?? []) !== JSON.stringify(actions);
    const group =
      buttonDraft.groupMode === "existing"
        ? buttonDraft.existingGroup.trim()
        : buttonDraft.newGroup.trim();
    if (buttonDraft.groupMode === "new" && groups.includes(group))
      return setError(`${group} はすでにあります`);
    const buttons = config.buttons.map((button) =>
      button.id === buttonDraft.id
        ? {
            ...button,
            label,
            group: group && group !== DEFAULT_BUTTON_GROUP ? group : undefined,
            showInSidebar: buttonDraft.showInSidebar,
            showInOverlay: buttonDraft.showInOverlay,
            overlayPageId: buttonDraft.overlayPageId ?? undefined,
            aliases: aliases(buttonDraft.aliasesInput),
            description: buttonDraft.description.trim() || undefined,
            actions,
          }
        : button,
    );
    const nextGroups =
      group && group !== DEFAULT_BUTTON_GROUP && !config.groups.includes(group)
        ? [...config.groups, group]
        : config.groups;
    const projects =
      buttonDraft.showInSidebar || buttonDraft.showInOverlay
        ? config.projects
        : config.projects.map((project) => ({
            ...project,
            ...(project.nextStep
              ? {
                  nextStep: {
                    ...project.nextStep,
                    buttonIds: project.nextStep.buttonIds.filter((item) => item !== buttonDraft.id),
                  },
                }
              : {}),
            ...(project.legacyNextStepSettings
              ? {
                  legacyNextStepSettings: {
                    ...project.legacyNextStepSettings,
                    buttonIds: project.legacyNextStepSettings.buttonIds.filter(
                      (item) => item !== buttonDraft.id,
                    ),
                  },
                }
              : {}),
          }));
    if (
      await persist(
        { ...config, groups: nextGroups, buttons, projects },
        `${label} を保存しました`,
        changed ? () => deleteButtonIconCache(buttonDraft.id).catch(() => undefined) : undefined,
      )
    ) {
      setButtonDraft(null);
      setButtonInitialDraft(null);
    }
  };
  const requestCloseButtonEdit = () => {
    if (!buttonDraft) return;
    if (JSON.stringify(buttonDraft) === JSON.stringify(buttonInitialDraft)) {
      setError(null);
      setButtonDraft(null);
      setButtonInitialDraft(null);
      return;
    }
    setConfirmation({
      title: "変更を破棄しますか？",
      message: "保存していない編集内容は失われます。",
      confirmLabel: "破棄して閉じる",
      tone: "danger",
      onConfirm: () => {
        setError(null);
        setButtonDraft(null);
        setButtonInitialDraft(null);
      },
    });
  };
  const deleteButton = (button: LauncherButton) => {
    setMenu(null);
    setConfirmation({
      title: "ボタンを削除しますか？",
      subject: `「${button.label}」`,
      message: "この操作は元に戻せません。",
      confirmLabel: "削除する",
      tone: "danger",
      onConfirm: async () => {
        const latest = configRef.current;
        if (!latest) return false;
        return persist(
          {
            ...latest,
            buttons: latest.buttons.filter((item) => item.id !== button.id),
            projects: latest.projects.map((project) => ({
              ...project,
              ...(project.nextStep
                ? {
                    nextStep: {
                      ...project.nextStep,
                      buttonIds: project.nextStep.buttonIds.filter((item) => item !== button.id),
                    },
                  }
                : {}),
              ...(project.legacyNextStepSettings
                ? {
                    legacyNextStepSettings: {
                      ...project.legacyNextStepSettings,
                      buttonIds: project.legacyNextStepSettings.buttonIds.filter(
                        (item) => item !== button.id,
                      ),
                    },
                  }
                : {}),
            })),
          },
          // V165 PR 3.12: no "deleted" line; the tile is gone, which says it.
          null,
          () => deleteButtonIconCache(button.id).catch(() => undefined),
          true,
        );
      },
    });
  };
  const revealButton = async (button: LauncherButton) => {
    setMenu(null);
    setError(null);
    try {
      // V165 PR 4a: no "shown" line; the Explorer window that opens says it.
      await revealLauncherItem(button.id);
    } catch {
      setError("エクスプローラーで表示できませんでした");
    }
  };
  const buttonMenu = (event: MouseEvent<HTMLElement>, button: LauncherButton) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      kind: "button",
      button,
      x: event.clientX,
      y: event.clientY,
      opener: event.currentTarget,
    });
  };
  const pageMenu = (event: MouseEvent<HTMLElement>, page: OverlayPage) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      kind: "page",
      page,
      x: event.clientX,
      y: event.clientY,
      opener: event.currentTarget,
    });
  };
  const fixedPageMenu = (
    event: MouseEvent<HTMLElement>,
    fixedPageKey: "all" | "unclassified",
    colorId: ProjectColorId | null,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      kind: "fixedPage",
      fixedPageKey,
      colorId,
      x: event.clientX,
      y: event.clientY,
      opener: event.currentTarget,
    });
  };
  const keyboardMenu = (
    event: KeyboardEvent<HTMLElement>,
    target:
      | { kind: "button"; button: LauncherButton }
      | { kind: "page"; page: OverlayPage }
      | {
          kind: "fixedPage";
          fixedPageKey: "all" | "unclassified";
          colorId: ProjectColorId | null;
        },
  ) => {
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ ...target, x: rect.left, y: rect.bottom + 4, opener: event.currentTarget });
  };
  const pageDrag = (page: OverlayPage) => ({
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      setPageDragId(page.id);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(PAGE_DRAG_TYPE, page.id);
    },
    onDragEnd: () => setPageDragId(null),
    onDragOver: (event: DragEvent<HTMLElement>) => {
      const dragged = event.dataTransfer.getData(PAGE_DRAG_TYPE) || pageDragId;
      if (dragged && dragged !== page.id) event.preventDefault();
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      const dragged = event.dataTransfer.getData(PAGE_DRAG_TYPE) || pageDragId;
      if (!dragged || dragged === page.id) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      setPageDragId(null);
      void movePageTo(dragged, page.id, event.clientX >= rect.left + rect.width / 2);
    },
  });
  return {
    addButtonToSidebar,
    blocking: Boolean(pageDraft || confirmation),
    buttonDraft,
    buttonMenu,
    canMoveButton,
    confirmation,
    deleteButton,
    deletePage,
    dragActive,
    editButton,
    error,
    fixedPageMenu,
    groups,
    keyboardMenu,
    menu,
    movePage,
    movePageTo,
    moveButton,
    moveButtonToPage,
    onDragOver,
    onDrop,
    pageDraft,
    pageDrag,
    pageError,
    pageMenu,
    pages,
    revealButton,
    canRevealButton: canRevealLauncherButton,
    reorderAnnouncement,
    reorderVisibleButtons,
    requestCloseButtonEdit,
    saveButton,
    savePage,
    setButtonDraft,
    setConfirmation,
    setError,
    setFixedPageColor,
    setMenu,
    setPageColor,
    setPageDraft,
    status,
    searchActive,
  };
}
export type DictionaryFeatureParityController = ReturnType<typeof useDictionaryFeatureParity>;
