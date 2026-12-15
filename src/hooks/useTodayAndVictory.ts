import { eligibleSwapSlots, planSwap, swapConflict, type SwapChoice } from "../todaySwap";
import { timerSourceKey } from "../sourceEdit";
import { useCallback, useRef, useState } from "react";
import type { Dispatch, KeyboardEvent, MutableRefObject, SetStateAction } from "react";
import type { DialogDraftLink } from "../app/useDialogDraft";
import { createStableId, toThreeNoteDraft, todayBatchComplete, todayEntries, todayTimerSourceId } from "../app/helpers";
import type { PersistResult } from "../app/saveQueue";
import { saveNotesForDate, undoTodaySelection } from "../tauri";
import { timerRunsTodayItem } from "../timerSource";
import { TODAY_ITEM_LIMIT } from "../constants";
import { buildTodayCandidates, todayItemFromCandidate, wishlistSourceKey } from "../todayCandidates";
import { mergeSavedNotesDate } from "../notesHistoryMerge";
import { removeVictoryHistoryText, syncVictoryHistory } from "../victoryHistory";
import type { AppConfig, InboxItem, NotesHistoryResponse, TodayItem } from "../types";
import type { CompletionFeedback, NotesSaveStatus } from "../app/dashboardTypes";
import type { SharedDeps } from "./sharedDeps";

import type { TodayCandidate } from "../todayCandidates";
import { todaySourceKey } from "../app/helpers";

export interface TodayAndVictoryDeps
  extends Pick<
    SharedDeps,
    | "activeTimerRef"
    | "config"
    | "configRef"
    | "mainScrollAreaRef"
    | "persistConfig"
    | "showCompletionFeedback"
    | "showToast"
  > {
  announceToday: (message: string) => void;
  announceReorder: (label: string, position: number) => void;
  closeTodayPicker: () => void;
  commitServerConfig: (next: AppConfig) => void;
  /** v2.0.1 R2 (敵対的レビュー M-17): runs a write made by Rust in its turn of the save queue. */
  runInSaveQueue: <T>(task: () => Promise<T>) => Promise<T>;
  notesHistory: NotesHistoryResponse | null;
  historyWrites: MutableRefObject<{ revision: number; saving: number }>;
  notesSaveTimersRef: MutableRefObject<Map<string, number>>;
  resetInProgressRef: MutableRefObject<boolean>;
  seenCompletionFeedbackRef: MutableRefObject<Set<string>>;
  setBanner: Dispatch<SetStateAction<string | null>>;
  setCompletionFeedback: Dispatch<SetStateAction<CompletionFeedback | null>>;
  setNotesHistory: Dispatch<SetStateAction<NotesHistoryResponse | null>>;
  setNotesSaveStatus: Dispatch<SetStateAction<NotesSaveStatus>>;
  setTodayPickerAddedWishes: Dispatch<SetStateAction<InboxItem[]>>;
  setTodayPickerDraftItems: Dispatch<SetStateAction<TodayItem[]>>;
  setTodayPickerDragIndex: Dispatch<SetStateAction<number | null>>;
  setTodayPickerSaving: Dispatch<SetStateAction<boolean>>;
  setTodayTriggerDraft: Dispatch<SetStateAction<string>>;
  setTodayTriggerEditingIndex: Dispatch<SetStateAction<number | null>>;
  setVictoryEditing: Dispatch<SetStateAction<boolean>>;
  todayPickerAddedWishes: InboxItem[];
  todayPickerCandidateSelected: (candidate: TodayCandidate) => boolean;
  todayPickerDraftItems: TodayItem[];
  todayPickerDragIndex: number | null;
  todayPickerFilter: string;
  todayPickerInitialItemsRef: MutableRefObject<TodayItem[]>;
  /** V170 A7: the Picker's quick-add line (TodayPickerHost sets it on every render). */
  todayPickerQuickTextLiveRef: MutableRefObject<DialogDraftLink<string> | null>;
  todayPickerSaving: boolean;
  todayPickerSavingRef: MutableRefObject<boolean>;
  todayTriggerDraft: string;
  victoryInputRef: MutableRefObject<HTMLInputElement | null>;
  victoryNavigationRef: MutableRefObject<HTMLButtonElement | null>;
  victorySaveRef: MutableRefObject<Promise<boolean> | null>;
  writeGenerationRef: MutableRefObject<number>;
}

export function useTodayAndVictory(deps: TodayAndVictoryDeps) {
  const {
    activeTimerRef,
    config,
    configRef,
    persistConfig,
    setTodayPickerDraftItems,
    setTodayTriggerDraft,
    setTodayTriggerEditingIndex,
    setVictoryEditing,
    showToast,
    todayPickerDraftItems,
    todayTriggerDraft,
    mainScrollAreaRef,
    seenCompletionFeedbackRef,
    setCompletionFeedback,
    showCompletionFeedback,
    todayPickerSaving,
    todayPickerSavingRef,
    setTodayPickerSaving,
    victoryInputRef,
    victoryNavigationRef,
    victorySaveRef,
    setBanner,
    commitServerConfig,
    runInSaveQueue,
    resetInProgressRef,
    historyWrites, notesSaveTimersRef,
    writeGenerationRef,
    setNotesSaveStatus,
    notesHistory,
    setNotesHistory,
    todayPickerAddedWishes,
    setTodayPickerAddedWishes,
    todayPickerInitialItemsRef,
    todayPickerQuickTextLiveRef,
    todayPickerFilter,
    closeTodayPicker,
    todayPickerDragIndex,
    setTodayPickerDragIndex,
    todayPickerCandidateSelected,
    announceToday,
    announceReorder,
  } = deps;

  const updateVictoryText = (text: string) => {
    if (!config) return Promise.resolve(false);
    if (!text.trim()) {
      seenCompletionFeedbackRef.current.delete(`victory:${config.today.date}`);
      setCompletionFeedback((current) => (current?.kind === "victory" ? null : current));
    }
    const victory = {
      text,
      done: text.trim() ? config.today.victory.done : false,
    };
    const victoryHistory = syncVictoryHistory(config.victoryHistory, config.today.date, victory);
    return persistConfig({ ...config, today: { ...config.today, victory }, victoryHistory }).then(
      (result: PersistResult) => result === "ok",
    );
  };

  const clearVictoryAutoFocus = (event: { currentTarget: HTMLElement }) => {
    delete event.currentTarget.dataset.autoFocus;
  };

  const enterVictoryEditing = () => {
    victorySaveRef.current = null;
    setVictoryEditing(true);
    window.requestAnimationFrame(() => victoryInputRef.current?.focus({ preventScroll: true }));
  };

  const leaveVictoryEditing = () => {
    setVictoryEditing(false);
    window.requestAnimationFrame(() => victoryNavigationRef.current?.focus({ preventScroll: true }));
  };

  const applyVictorySuggestion = (text: string) => {
    const scrollArea = mainScrollAreaRef.current;
    const scrollTop = scrollArea?.scrollTop ?? 0;
    setVictoryEditing(true);
    victorySaveRef.current = updateVictoryText(text);
    void victorySaveRef.current.then(() => {
      window.requestAnimationFrame(() => {
        if (scrollArea?.isConnected) scrollArea.scrollTop = scrollTop;
        victoryInputRef.current?.focus({ preventScroll: true });
        window.requestAnimationFrame(() => {
          if (scrollArea?.isConnected) scrollArea.scrollTop = scrollTop;
        });
      });
    });
  };

  // V170 X2: the × on a suggestion takes the condition out of config.victoryHistory.
  const removeVictorySuggestion = (text: string) => {
    const current = configRef.current;
    if (!current) return;
    const victoryHistory = removeVictoryHistoryText(current.victoryHistory, text);
    if (victoryHistory !== current.victoryHistory) {
      void persistConfig({ ...current, victoryHistory });
    }
    window.requestAnimationFrame(() => victoryInputRef.current?.focus({ preventScroll: true }));
  };

  const toggleVictoryDone = () => {
    const current = configRef.current;
    if (!current) return;
    const text = current.today.victory.text.trim();
    if (!text) {
      showToast("warn", "勝利条件を入力してください");
      return;
    }

    const victory = {
      ...current.today.victory,
      done: !current.today.victory.done,
    };
    const victoryHistory = syncVictoryHistory(current.victoryHistory, current.today.date, victory);
    void persistConfig({ ...current, today: { ...current.today, victory }, victoryHistory }).then((result: PersistResult) => {
      const saved = result === "ok";
      if (saved && victory.done) {
        showCompletionFeedback({
          key: `victory:${current.today.date}`,
          kind: "victory",
          label: text,
        });
      } else if (saved) {
        seenCompletionFeedbackRef.current.delete(`victory:${current.today.date}`);
        setCompletionFeedback((feedback) => (feedback?.kind === "victory" ? null : feedback));
      }
    });
  };

  const handleVictoryKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      leaveVictoryEditing();
      return;
    }
    void (victorySaveRef.current ?? Promise.resolve(true)).then((saved) => {
      if (saved) leaveVictoryEditing();
    });
  };

  const sourceSnapshotForUndo = (current: AppConfig, sourceKey: string): unknown | null => {
    if (sourceKey.startsWith("project:")) {
      return current.projects.find((project) => `project:${project.id}` === sourceKey) ?? null;
    }
    if (sourceKey.startsWith("wishlist:")) {
      return current.inbox.find((item) => `wishlist:${item.id}` === sourceKey) ?? null;
    }
    return null;
  };

  const undoTodaySelectionOperation = async (input: {
    operationId: string;
    dayKey: string;
    sourceKey: string;
    item: TodayItem | null;
    previousSourceKey: string | null;
    nextSourceKey: string | null;
    sourceSnapshot: unknown | null;
    restoreExclusion: boolean;
  }) => {
    const current = configRef.current;
    if (!current) return false;
    if (
      activeTimerRef.current?.sourceId === `today:${input.sourceKey}` ||
      (input.sourceKey.startsWith("project:") &&
        activeTimerRef.current?.sourceId === input.sourceKey.slice("project:".length))
    ) {
      showToast("warn", "タイマーを停止してから元に戻してください");
      return false;
    }
    // v2.0.1 R2 (敵対的レビュー M-17): the undo waits for the saves queued before it, and what it
    // wrote is put on the screen only when nothing newer was made on the screen meanwhile (that
    // newer save follows it in the queue and is the one that stays).
    try {
      return await runInSaveQueue(async () => {
        const before = configRef.current;
        const generation = writeGenerationRef.current;
        const response = await undoTodaySelection(input);
        if (resetInProgressRef.current || generation !== writeGenerationRef.current) return false;
        if (before !== configRef.current) {
          showToast("warn", "ほかの変更と重なったため、元に戻せませんでした");
          return false;
        }
        commitServerConfig(response.config);
        setBanner(null);
        return true;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `元に戻せません: ${message}`);
      return false;
    }
  };

  async function removeTodayItem(sourceKey: string) {
    const current = configRef.current;
    if (!current) return;
    const index = current.today.items.findIndex(
      (item, itemIndex) => todaySourceKey(item, itemIndex) === sourceKey,
    );
    const target = current.today.items[index];
    if (!target) return;
    if (
      timerRunsTodayItem(
        todayEntries(current.today.items),
        activeTimerRef.current,
        todayTimerSourceId(target, index),
        sourceKey,
      )
    ) {
      showToast("warn", "タイマーを停止してから外してください");
      return;
    }
    // Keep legacy timer identities stable when an earlier card is removed.
    const stableItems = current.today.items.map((item, itemIndex) =>
      item.sourceKey?.trim() ? item : { ...item, sourceKey: todaySourceKey(item, itemIndex) },
    );
    const removedItem = stableItems[index];
    if (!removedItem) return;
    const operationId = createStableId();
    const previousSourceKey = index > 0 ? (stableItems[index - 1]?.sourceKey ?? null) : null;
    const nextSourceKey = stableItems[index + 1]?.sourceKey ?? null;
    const items = stableItems.filter((_, itemIndex) => itemIndex !== index);
    setTodayTriggerEditingIndex(null);
    if (
      (await persistConfig({
        ...current,
        today: {
          ...current.today,
          items,
          selectionMutationTokens: {
            ...current.today.selectionMutationTokens,
            [sourceKey]: operationId,
          },
        },
      })) === "ok"
    ) {
      showToast("neutral", "今日の3件から外しました", {
        detail: "元の次の一手・やりたいことは残ります",
        actionLabel: "元に戻す",
        onAction: () =>
          undoTodaySelectionOperation({
            operationId,
            dayKey: current.today.date,
            sourceKey,
            item: removedItem,
            previousSourceKey,
            nextSourceKey,
            sourceSnapshot: sourceSnapshotForUndo(current, sourceKey),
            restoreExclusion: false,
          }),
      });
    }
  }

  const beginTodayTriggerEdit = (index: number) => {
    if (!config) return;
    setTodayTriggerDraft(config.today.items[index]?.trigger ?? "");
    setTodayTriggerEditingIndex(index);
  };

  const cancelTodayTriggerEdit = () => {
    setTodayTriggerDraft("");
    setTodayTriggerEditingIndex(null);
  };

  const commitTodayTriggerEdit = (index: number) => {
    if (!config) return;
    const trigger = todayTriggerDraft.trim();
    const items = config.today.items.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      const nextItem = { ...item };
      if (trigger) {
        nextItem.trigger = trigger;
      } else {
        delete nextItem.trigger;
      }
      return nextItem;
    });
    cancelTodayTriggerEdit();
    void persistConfig({ ...config, today: { ...config.today, items } });
  };

  const handleTodayTriggerKeyDown = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitTodayTriggerEdit(index);
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelTodayTriggerEdit();
      event.currentTarget.blur();
    }
  };

  const scheduleNotesSave = (key: string, save: () => Promise<void>, immediate = false) => {
    if (resetInProgressRef.current) return;
    const existing = notesSaveTimersRef.current.get(key);
    if (existing !== undefined) window.clearTimeout(existing);
    const writeGeneration = writeGenerationRef.current;
    const run = () => {
      notesSaveTimersRef.current.delete(key);
      if (resetInProgressRef.current || writeGeneration !== writeGenerationRef.current) return;
      historyWrites.current.saving++;
      void save().finally(() => { historyWrites.current.saving--; historyWrites.current.revision++; });
    };
    if (immediate) {
      run();
      return;
    }
    setNotesSaveStatus("saving");
    notesSaveTimersRef.current.set(key, window.setTimeout(run, 500));
  };

  // v1.8.0 E3 (敵対的レビュー H-17): how many times each date was typed in, so the answer of an
  // older save does not put that date back to what it held then.
  const historyNoteRevisionRef = useRef(new Map<string, number>());
  const bumpHistoryNoteRevision = (date: string) => {
    const next = (historyNoteRevisionRef.current.get(date) ?? 0) + 1;
    historyNoteRevisionRef.current.set(date, next);
    return next;
  };
  const isNewestHistoryNoteRevision = (date: string, revision: number) =>
    (historyNoteRevisionRef.current.get(date) ?? 0) === revision;

  const flushHistoryNotesSave = (date: string) => {
    if (!notesHistory || !notesSaveTimersRef.current.has("history-" + date)) return;
    const items = notesHistory.entries.find((entry) => entry.date === date)?.items ?? [];
    const revision = historyNoteRevisionRef.current.get(date) ?? 0;
    const generation = writeGenerationRef.current;
    scheduleNotesSave(
      `history-${date}`,
      async () => {
        try {
          const response = await saveNotesForDate({ date, items });
          if (generation !== writeGenerationRef.current) return;
          setNotesHistory((current) =>
            mergeSavedNotesDate(
              current,
              response,
              date,
              isNewestHistoryNoteRevision(date, revision),
            ),
          );
          setNotesSaveStatus("saved");
        } catch (error) {
          setNotesSaveStatus("error");
          const message = error instanceof Error ? error.message : String(error);
          showToast("error", `できたことノートを保存できません: ${message}`);
        }
      },
      true,
    );
  };

  const updateHistoryNoteText = (date: string, index: number, text: string) => {
    if (!notesHistory) return;

    const nextEntries = notesHistory.entries.map((entry) => {
      if (entry.date !== date) return entry;
      const nextItems = toThreeNoteDraft(entry.items).map((item, itemIndex) =>
        itemIndex === index ? text : item,
      );
      return { ...entry, items: nextItems };
    });
    setNotesHistory({ ...notesHistory, entries: nextEntries });
    historyWrites.current.revision++;
    const revision = bumpHistoryNoteRevision(date);
    const generation = writeGenerationRef.current;

    scheduleNotesSave(`history-${date}`, async () => {
      try {
        const response = await saveNotesForDate({
          date,
          items: nextEntries.find((entry) => entry.date === date)?.items ?? [],
        });
        if (generation !== writeGenerationRef.current) return;
        setNotesHistory((current) =>
          mergeSavedNotesDate(current, response, date, isNewestHistoryNoteRevision(date, revision)),
        );
        setNotesSaveStatus("saved");
      } catch (error) {
        setNotesSaveStatus("error");
        const message = error instanceof Error ? error.message : String(error);
        showToast("error", `できたことノートを保存できません: ${message}`);
      }
    });
  };

  const [swapChoice, setSwapChoice] = useState<SwapChoice | null>(null);
  const [swapSaving, setSwapSaving] = useState(false);
  const swapLock = useRef(false);
  const closeSwap = useCallback(() => {
    if (!swapLock.current) setSwapChoice(null);
  }, []);

  async function saveSwap(choice: SwapChoice, slot: number, operationId: string, undo: boolean) {
    const current = configRef.current;
    if (!current || swapLock.current) return false;
    const plan = planSwap(choice, slot, current, activeTimerRef.current?.sourceId, operationId, undo);
    if (!plan) {
      showToast("warn", undo ? "対象が変更されたため元に戻せません" : swapConflict);
      if (!undo) closeSwap();
      return false;
    }
    swapLock.current = true;
    setSwapSaving(true);
    try {
      if (await persistConfig(plan.config, false, { swap: plan.swap }) !== "ok") return false;
      if (!undo) {
        setSwapChoice(null);
        setTodayTriggerEditingIndex(null);
        showToast("ok", "今日の3件を入れ替えました", {
          actionLabel: "元に戻す",
          onAction: () => saveSwap(choice, slot, operationId, true),
        });
      }
      return true;
    } finally {
      swapLock.current = false;
      setSwapSaving(false);
    }
  }

  function selectSwap(slot: number) {
    if (swapChoice) void saveSwap(swapChoice, slot, "swap:" + createStableId(), false);
  }

  async function addCandidateToToday(candidate: TodayCandidate, insertionIndex?: number) {
    const current = configRef.current;
    if (!current || !candidate.text.trim() || swapLock.current) return false;
    const matchingSourceKeys = new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])]);
    if (
      current.today.items.some((item, index) => matchingSourceKeys.has(todaySourceKey(item, index)))
    ) {
      showToast("warn", "今日の3件に既にあります");
      return false;
    }
    if (current.today.items.length >= TODAY_ITEM_LIMIT) {
      const running = activeTimerRef.current?.sourceId;
      if (running && timerSourceKey(current, running) === candidate.sourceKey) {
        showToast("warn", "タイマーを停止してから入れ替えてください");
        return false;
      }
      const slots = eligibleSwapSlots(current, running);
      if (!slots.length) {
        showToast("neutral", todayBatchComplete(current.today.items)
          ? "今日の3件はすべて完了しました。入れ替えはできません"
          : "未完了の一手は実行中です。入れ替えはできません");
        return false;
      }
      setSwapChoice({ opened: current, incoming: candidate, slots });
      return false;
    }
    const scrollArea = mainScrollAreaRef.current;
    const scrollTopBeforeSave = scrollArea?.scrollTop;

    const selectionMutationTokens = { ...current.today.selectionMutationTokens };
    for (const key of matchingSourceKeys) delete selectionMutationTokens[key];
    const items = [...current.today.items];
    items.splice(
      Math.min(Math.max(0, insertionIndex ?? items.length), items.length),
      0,
      todayItemFromCandidate(candidate),
    );
    const savePromise = persistConfig({
      ...current,
      today: {
        ...current.today,
        items,
        selectionMutationTokens,
      },
    });
    if (scrollArea && scrollTopBeforeSave !== undefined) {
      scrollArea.scrollTop = scrollTopBeforeSave;
      window.requestAnimationFrame(() => {
        if (scrollArea.isConnected) scrollArea.scrollTop = scrollTopBeforeSave;
      });
    }
    const saved = (await savePromise) === "ok";
    if (saved && scrollArea && scrollTopBeforeSave !== undefined) {
      scrollArea.scrollTop = scrollTopBeforeSave;
    }
    if (saved) announceToday(`今日の3件に追加しました。現在${items.length}件です`);
    return saved;
  }

  // P10-10 (§6.1): the Picker only edits a draft. "決定" is the single save point.
  const saveTodayPickerDraft = async (items = todayPickerDraftItems) => {
    const current = configRef.current;
    if (!current || todayPickerSavingRef.current) return false;
    const addedWishes = todayPickerAddedWishes;
    if (
      JSON.stringify(current.today.items) !== JSON.stringify(todayPickerInitialItemsRef.current)
    ) {
      // Something else (a finishing Timer, another window) changed Today3 while the Picker was open.
      const rebuilt = current.today.items.map((item) => ({
        ...item,
        ...(item.buttonIds ? { buttonIds: [...item.buttonIds] } : {}),
      }));
      todayPickerInitialItemsRef.current = rebuilt;
      setTodayPickerDraftItems(rebuilt);
      showToast("warn", "今日の3件がほかの所で変わりました。もう一度選んでください");
      return false;
    }
    if (
      addedWishes.length === 0 &&
      JSON.stringify(items) === JSON.stringify(current.today.items)
    ) {
      closeTodayPicker();
      return true;
    }
    todayPickerSavingRef.current = true;
    setTodayPickerSaving(true);
    // V163-B7: the quick-added wishes and Today3 are saved together, in this one write.
    const saved = await persistConfig({
      ...current,
      ...(addedWishes.length > 0 ? { inbox: [...current.inbox, ...addedWishes] } : {}),
      today: {
        ...current.today,
        items,
      },
    });
    if (saved === "ok") {
      todayPickerSavingRef.current = false;
      closeTodayPicker();
      announceToday(`今日の3件を更新しました。現在${items.length}件です`);
      return true;
    }
    todayPickerSavingRef.current = false;
    setTodayPickerSaving(false);
    return false;
  };

  const chooseTodayCandidate = (candidate: TodayCandidate, index = todayPickerDraftItems.length) => {
    if (todayPickerSaving || todayPickerDraftItems.length >= TODAY_ITEM_LIMIT) return;
    const matchingSourceKeys = new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])]);
    if (
      todayPickerDraftItems.some((item, index) =>
        matchingSourceKeys.has(todaySourceKey(item, index)),
      )
    ) {
      return;
    }
    const items = [...todayPickerDraftItems];
    items.splice(index, 0, todayItemFromCandidate(candidate));
    setTodayPickerDraftItems(items);
  };

  // V163-B7: one line of quick add inside the Picker. The wish is only a draft until 決定
  // (P10-10 §6.1: one save point); when Today3 has room it also joins the draft at once.
  const addTodayPickerQuickWish = () => {
    if (todayPickerSaving) return;
    const text = (todayPickerQuickTextLiveRef.current?.get() ?? "").trim().slice(0, 120);
    if (!text) return;
    const current = configRef.current;
    if (!current) return;
    const projectId =
      todayPickerFilter !== "all" && todayPickerFilter !== "unassigned"
        ? todayPickerFilter
        : undefined;
    const wish: InboxItem = {
      id: createStableId(),
      text,
      ...(projectId ? { projectId } : {}),
      buttonIds: [],
    };
    const nextAdded = [...todayPickerAddedWishes, wish];
    setTodayPickerAddedWishes(nextAdded);
    todayPickerQuickTextLiveRef.current?.update("");
    const candidate = buildTodayCandidates({
      ...current,
      inbox: [...current.inbox, ...nextAdded],
    }).find((entry) => entry.sourceKey === wishlistSourceKey(wish, 0));
    if (!candidate) return;
    const hasRoom = todayPickerDraftItems.length < TODAY_ITEM_LIMIT;
    if (!hasRoom) {
      showToast("warn", "今日の3件は3件埋まっています。候補に追加しました");
      return;
    }
    if (todayPickerCandidateSelected(candidate)) return;
    setTodayPickerDraftItems([...todayPickerDraftItems, todayItemFromCandidate(candidate)]);
  };

  const removeTodayPickerDraftItem = (index: number) => {
    if (todayPickerSaving) return;
    const draftItem = todayPickerDraftItems[index];
    if (
      draftItem &&
      timerRunsTodayItem(
        todayEntries(todayPickerDraftItems),
        activeTimerRef.current,
        todayTimerSourceId(draftItem, index),
        todaySourceKey(draftItem, index),
      )
    ) {
      showToast("warn", "タイマーを停止してから外してください");
      return;
    }
    setTodayPickerDraftItems(todayPickerDraftItems.filter((_, itemIndex) => itemIndex !== index));
  };

  const moveTodayPickerItem = (fromIndex: number, toIndex: number) => {
    if (todayPickerSaving) return;
    if (fromIndex === toIndex) return;
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= todayPickerDraftItems.length ||
      toIndex >= todayPickerDraftItems.length
    ) {
      return;
    }
    const nextItems = [...todayPickerDraftItems];
    const [moved] = nextItems.splice(fromIndex, 1);
    if (!moved) return;
    nextItems.splice(toIndex, 0, moved);
    setTodayPickerDraftItems(nextItems);
    setTodayPickerDragIndex(null);
    announceReorder(moved.text || "未入力", toIndex + 1);
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-today-picker-slot-index="${toIndex}"]`)
        ?.focus();
    });
  };

  const moveTodayPickerItemToIndex = (index: number) => {
    if (todayPickerDragIndex === null) return;
    moveTodayPickerItem(
      todayPickerDragIndex,
      Math.min(index, Math.max(0, todayPickerDraftItems.length - 1)),
    );
  };

  const startNextTodayBatch = async () => {
    // V165 PR 2.7: the same condition the button uses (exactly 3 items, all done). One or two done
    // items must never clear today.items or selectionMutationTokens.
    if (!config || !todayBatchComplete(config.today.items)) return;
    const saved = await persistConfig({
      ...config,
      today: { ...config.today, items: [], selectionMutationTokens: {} },
    });
    if (saved !== "ok") return;
    showToast("ok", "次の3件を選べます");
    return true;
  };

  return {
    addTodayPickerQuickWish,
    updateVictoryText,
    clearVictoryAutoFocus,
    enterVictoryEditing,
    leaveVictoryEditing,
    applyVictorySuggestion,
    removeVictorySuggestion,
    toggleVictoryDone,
    handleVictoryKeyDown,
    sourceSnapshotForUndo,
    undoTodaySelectionOperation,
    removeTodayItem,
    beginTodayTriggerEdit,
    cancelTodayTriggerEdit,
    commitTodayTriggerEdit,
    handleTodayTriggerKeyDown,
    scheduleNotesSave,
    flushHistoryNotesSave,
    updateHistoryNoteText,
    addCandidateToToday,
    swapChoice, swapSaving, closeSwap, selectSwap,
    todayItemFromCandidate,
    saveTodayPickerDraft,
    chooseTodayCandidate,
    removeTodayPickerDraftItem,
    moveTodayPickerItem,
    moveTodayPickerItemToIndex,
    startNextTodayBatch,
  };
}
