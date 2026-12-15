import type { Dispatch, DragEvent, KeyboardEvent, MouseEvent, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BUTTON_GROUP, OVERLAY_PAGE_NAME_MAX_CHARS } from "../../constants";
import {
  moveIdToSlot,
  normalizedDictionaryOrder,
  replaceVisibleOrder,
} from "./dictionaryTileReorder";
import { canRevealLauncherButton } from "../../launcherReveal";
import {
  getButtonsForOverlayPage,
  OVERLAY_UNCLASSIFIED_PAGE_KEY,
  overlayPageIdFromKey,
  overlayCustomPageKey,
} from "../../overlayPages";
import {
  deleteButtonIconCache,
  revealLauncherItem,
  saveConfigAndNotifyDashboard,
} from "../../tauri";
import type { AppConfig, LauncherButton, OverlayPage, ProjectColorId } from "../../types";
import type { ConfirmDialogRequest } from "../ConfirmDialog";
import {
  type ButtonDraft,
  type PageDraft,
  type Menu,
  PAGE_DRAG_TYPE,
  STATUS_DISPLAY_MS,
  id,
  groupOf,
  valueOf,
  toDraft,
  makeAction,
  iconFor,
  stripDraft,
  groupsOf,
  aliases,
  buttonId,
  copiedPageName,
} from "./dictionaryItemModel";
import { useDictionaryFileDrop } from "./useDictionaryFileDrop";

type Input = {
  config: AppConfig | null;
  setConfig: Dispatch<SetStateAction<AppConfig | null>>;
  selectedPageKey: string;
  searchActive: boolean;
  selectPage: (key: string) => void;
  /** V165 PR 3.12: a dropped item was registered (or already there): select and show it. */
  showRegisteredButton: (buttonId: string) => void;
};

export function useDictionaryItemActions({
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
  const [savingItem, setSavingItem] = useState(false);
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
  // v2.0.1 R2 (敵対的レビュー M-31): the save that is running now, so a drop can wait for it.
  const inFlight = useRef<Promise<boolean> | null>(null);
  const persist = useCallback(
    async (
      next: AppConfig,
      message: string | null,
      afterSave?: () => Promise<void>,
      throwOnFailure = false,
    ) => {
      if (saving.current) return false;
      saving.current = true;
      setSavingItem(true);
      setError(null);
      let finish: (saved: boolean) => void = () => undefined;
      inFlight.current = new Promise<boolean>((resolve) => {
        finish = resolve;
      });
      let saved = false;
      try {
        const response = await saveConfigAndNotifyDashboard(next);
        await afterSave?.();
        configRef.current = response.config;
        setConfig(response.config);
        showStatus(message);
        saved = true;
        return true;
      } catch (cause) {
        const failure = `保存できません: ${cause instanceof Error ? cause.message : String(cause)}`;
        setError(failure);
        if (throwOnFailure) throw new Error(failure, { cause });
        return false;
      } finally {
        saving.current = false;
        setSavingItem(false);
        inFlight.current = null;
        finish(saved);
      }
    },
    [setConfig, showStatus],
  );
  /**
   * v2.0.1 R2 (敵対的レビュー M-31): a save built from the settings as they are when its turn
   * comes. Drops that arrive one after another wait for the save before them (before, the second
   * one was thrown away without a word while the first was still saving).
   */
  const persistFromLatest = useCallback(
    async (build: (latest: AppConfig) => AppConfig | null, message: string | null) => {
      while (inFlight.current) await inFlight.current;
      const latest = configRef.current;
      if (!latest) return false;
      const next = build(latest);
      if (!next) return false;
      return persist(next, message);
    },
    [persist],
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
        // v1.8.0 D1: no line; the item is gone from this page and the tab's count changes.
        null,
      );
    },
    [persist],
  );
  const { onDragLeave, onDragOver, onDrop } = useDictionaryFileDrop({
    persistFromLatest,
    showRegisteredButton,
    setDragActive,
    setError,
    configRef,
    selectedPageKeyRef,
    searchActiveRef,
    recentDropRef,
    showStatus,
  });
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
      const added: OverlayPage = pageDraft.colorId
        ? { id: pageId, name, colorId: pageDraft.colorId }
        : { id: pageId, name };
      // v1.8.0 D1: from a tab's menu, right after that tab.
      const nextPages = [...pages];
      let at = nextPages.length;
      if (pageDraft.afterPageId === "") at = 0;
      else if (pageDraft.afterPageId) {
        const index = nextPages.findIndex((page) => page.id === pageDraft.afterPageId);
        if (index >= 0) at = index + 1;
      }
      nextPages.splice(at, 0, added);
      if (
        await persist(
          { ...config, overlayPages: nextPages },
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
  /**
   * v1.8.0 D1: 「ページを複製」: a new page right after this one, named with (1), with the same
   * color and a copy of each of its items (new ids, dictionary only, in the same order).
   */
  const duplicatePage = async (page: OverlayPage) => {
    setMenu(null);
    const latest = configRef.current;
    if (!latest) return false;
    const latestPages = latest.overlayPages ?? [];
    const index = latestPages.findIndex((item) => item.id === page.id);
    if (index < 0) return false;
    const source = latestPages[index]!;
    const existing = new Set(latestPages.map((item) => item.id));
    let pageId = `overlay-page-${id()}`;
    while (existing.has(pageId)) pageId = `overlay-page-${id()}`;
    const name = copiedPageName(source.name, latestPages, OVERLAY_PAGE_NAME_MAX_CHARS);
    const copy: OverlayPage = source.colorId
      ? { id: pageId, name, colorId: source.colorId }
      : { id: pageId, name };
    const items = getButtonsForOverlayPage(
      latest.buttons,
      overlayCustomPageKey(source.id),
      latestPages,
      latest.dictionaryOrder,
    );
    const buttons = [...latest.buttons];
    const copiedIds: string[] = [];
    for (const item of items) {
      const copied: LauncherButton = {
        ...structuredClone(item),
        id: buttonId(item.label, buttons),
        showInSidebar: false,
        showInOverlay: true,
        overlayPageId: pageId,
      };
      buttons.push(copied);
      copiedIds.push(copied.id);
    }
    const nextPages = [...latestPages];
    nextPages.splice(index + 1, 0, copy);
    const saved = await persist(
      {
        ...latest,
        overlayPages: nextPages,
        buttons,
        dictionaryOrder: [
          ...normalizedDictionaryOrder(latest.buttons, latest.dictionaryOrder),
          ...copiedIds,
        ],
      },
      `${name} を作りました`,
    );
    if (saved) selectPage(overlayCustomPageKey(pageId));
    return saved;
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
  const createButton = () => {
    if (!config) return;
    setError(null);
    const draft: ButtonDraft = {
      creating: true,
      id: "",
      label: "",
      groupMode: "existing",
      existingGroup: DEFAULT_BUTTON_GROUP,
      newGroup: "",
      showInSidebar: false,
      showInOverlay: true,
      overlayPageId: searchActive ? null : overlayPageIdFromKey(selectedPageKey),
      aliasesInput: "",
      description: "",
      actions: [makeAction("open_app")],
    };
    setButtonDraft(draft);
    setButtonInitialDraft(draft);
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
    const config = configRef.current;
    if (!config || !buttonDraft || saving.current) return;
    const label = buttonDraft.label.trim();
    if (!label) return setError("ラベルを入力してください");
    const actions = buttonDraft.actions.map(stripDraft);
    if (!actions[0] || actions.some((action) => !valueOf(action).trim()))
      return setError("実行アクションと内容を入力してください");
    const original = config.buttons.find((button) => button.id === buttonDraft.id);
    const changed = JSON.stringify(original?.actions ?? []) !== JSON.stringify(actions);
    const group =
      buttonDraft.groupMode === "existing"
        ? buttonDraft.existingGroup.trim()
        : buttonDraft.newGroup.trim();
    if (!buttonDraft.creating && !original) return setError("この項目はすでに削除されています");
    if (buttonDraft.groupMode === "new" && !group) return setError("グループ名を入力してください");
    if (buttonDraft.groupMode === "new" && groups.includes(group))
      return setError(`${group} はすでにあります`);
    if (buttonDraft.creating) {
      const latest = configRef.current;
      if (!latest) return;
      const pageId = buttonDraft.overlayPageId;
      if (pageId && !latest.overlayPages?.some(page => page.id === pageId)) {
        return setError("登録先のページを選び直してください。");
      }
      const item: LauncherButton = {
        id: buttonId(label, latest.buttons),
        label,
        icon: iconFor(actions[0]),
        actions,
        group: group && group !== DEFAULT_BUTTON_GROUP ? group : undefined,
        showInSidebar: buttonDraft.showInSidebar,
        showInOverlay: true,
        overlayPageId: pageId ?? undefined,
        aliases: aliases(buttonDraft.aliasesInput),
        description: buttonDraft.description.trim() || undefined,
      };
      const saved = await persist({
        ...latest,
        groups: item.group && !latest.groups.includes(item.group)
          ? [...latest.groups, item.group] : latest.groups,
        buttons: [...latest.buttons, item],
        dictionaryOrder: [...normalizedDictionaryOrder(latest.buttons, latest.dictionaryOrder), item.id],
      }, null);
      if (saved) {
        setButtonDraft(null);
        setButtonInitialDraft(null);
        showRegisteredButton(item.id);
      }
      return;
    }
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
    createButton,
    addButtonToSidebar,
    // v1.8.0 E3 (敵対的レビュー H-18): the item's edit dialog keeps the dictionary up too (a file
    // picker taking the focus no longer hides the window with the edit in it).
    savingItem,
    blocking: Boolean(pageDraft || confirmation || buttonDraft),
    buttonDraft,
    buttonMenu,
    canMoveButton,
    confirmation,
    deleteButton,
    deletePage,
    dragActive,
    duplicatePage,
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
    onDragLeave,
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
export type DictionaryItemActionsController = ReturnType<typeof useDictionaryItemActions>;
