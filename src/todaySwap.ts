import { todaySourceKey } from "./app/helpers";
import { TODAY_ITEM_LIMIT } from "./constants";
import { canonicalSourceKey, timerSourceKey } from "./sourceEdit";
import { todayCandidateFromConfig, todayItemFromCandidate, type TodayCandidate } from "./todayCandidates";
import { TodayItemSchema, type AppConfig, type TodayItem } from "./types";

export type SwapRequest = {
  slot: number;
  before: TodayItem;
  operationId: string;
  undo: boolean;
  previousTokens: Record<string, string>;
};

export type SwapChoice = {
  opened: AppConfig;
  incoming: TodayCandidate;
  slots: number[];
};

export const swapConflict = "今日の3件または元の一手が変わりました。もう一度選んでください";

const keyOf = (config: AppConfig, key: string) => canonicalSourceKey(config, key) ?? key;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function keyAt(config: AppConfig, index: number) {
  return keyOf(config, todaySourceKey(config.today.items[index]!, index));
}

export function eligibleSwapSlots(config: AppConfig, running: string | undefined) {
  const busy = running && timerSourceKey(config, running);
  return config.today.items.flatMap((item, index) =>
    item.done || busy === keyAt(config, index) || running === "today:" + todaySourceKey(item, index)
      ? [] : [index],
  );
}

function source(config: AppConfig, key: string) {
  if (key.startsWith("project:")) return config.projects.find((p) => "project:" + p.id === key)?.nextStep;
  return config.inbox.find((i) => "wishlist:" + i.id === key);
}

function changed(previous: AppConfig, next: AppConfig, key: string) {
  const slot = (config: AppConfig) => config.today.items.findIndex((_, i) => keyAt(config, i) === key);
  const a = slot(previous);
  const b = slot(next);
  return a !== b || !same(previous.today.items[a], next.today.items[b]) ||
    !same(source(previous, key), source(next, key));
}

// A moved row cannot revive an old undo by returning to its former position.
export function invalidateSwaps(previous: AppConfig | null, next: AppConfig, starting?: string) {
  if (!previous) return next;
  const tokens = next.today.selectionMutationTokens;
  const stale = new Set<string>();
  for (const [key, token] of Object.entries(previous.today.selectionMutationTokens)) {
    if (token.startsWith("swap:") && tokens[key] !== token) stale.add(token);
  }
  for (const [key, token] of Object.entries(tokens)) {
    if (!token.startsWith("swap:")) continue;
    if (previous.today.date !== next.today.date || key === starting ||
        previous.today.selectionMutationTokens[key] !== token || changed(previous, next, key)) {
      stale.add(token);
    }
  }
  if (!stale.size) return next;
  return {
    ...next,
    today: {
      ...next.today,
      selectionMutationTokens: Object.fromEntries(Object.entries(tokens).filter(([, id]) => !stale.has(id))),
    },
  };
}

export function planSwap(
  choice: SwapChoice,
  slot: number,
  current: AppConfig,
  running: string | undefined,
  operationId: string,
  undo = false,
) {
  const { opened, incoming } = choice;
  const original = opened.today.items[slot];
  const before = current.today.items[slot];
  if (!original || !before || !choice.slots.includes(slot) || opened.today.date !== current.today.date ||
      !eligibleSwapSlots(current, running).includes(slot)) return null;
  const removed = keyAt(opened, slot);
  const added = incoming.sourceKey;
  const pair = [removed, added];
  const matches = (key: string) => pair.includes(keyOf(current, key));
  const tokens = current.today.selectionMutationTokens;
  const adopted = TodayItemSchema.parse(todayItemFromCandidate(incoming));
  if (removed === added || !same(TodayItemSchema.parse(before), undo ? adopted : TodayItemSchema.parse(original)) ||
      (!undo && (current.today.items.length !== TODAY_ITEM_LIMIT || !same(current.today.items, opened.today.items))) ||
      (!undo && !same(incoming, todayCandidateFromConfig(current, added))) ||
      (running && matches(timerSourceKey(current, running) ?? running)) ||
      current.today.items.some((_, i) => i !== slot && matches(keyAt(current, i))) ||
      pair.some((key) => !same(source(opened, key), source(current, key)) ||
        tokens[key] !== (undo ? operationId : opened.today.selectionMutationTokens[key]))) return null;

  const selectionMutationTokens = { ...tokens };
  for (const key of Object.keys(tokens)) {
    if (matches(key)) delete selectionMutationTokens[key];
  }
  if (!undo) for (const key of pair) selectionMutationTokens[key] = operationId;
  const items = current.today.items.slice();
  items[slot] = undo ? original : adopted;
  const swap: SwapRequest = { slot, before, undo, operationId, previousTokens: tokens };
  return { swap, config: { ...current, today: { ...current.today, items, selectionMutationTokens } } };
}
