import { useCallback, useEffect, useRef, useState } from "react";
import type { AppConfig } from "../types";
import { todayBatchComplete } from "../app/helpers";
import type { CompletionFeedback } from "../app/dashboardTypes";
import type { SharedDeps } from "./sharedDeps";

const key = "life-launcher-v2-rest-v1";
type Rest = { date: string; phase: "rest" | "working" | "continue" };

function load(): Rest | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof saved?.date === "string" && ["rest", "working", "continue"].includes(saved.phase))
      return { date: saved.date, phase: saved.phase };
  } catch {
    /* This preference never changes a Today item. */
  }
  return null;
}

export function useTodayRest(showToast: SharedDeps["showToast"]) {
  const [state, setState] = useState(load);
  const live = useRef(state);
  const [reward, setReward] = useState<CompletionFeedback | null>(null);
  const update = useCallback(
    (next: Rest | null) => {
      if (live.current?.date === next?.date && live.current?.phase === next?.phase) return;
      live.current = next;
      setState(next);
      if (next?.phase !== "rest") setReward(null);
      try {
        if (next) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
      } catch {
        showToast("warn", "達成後の表示を次回の起動時に復元できません");
      }
    },
    [showToast],
  );

  // Only observe confirmed data. A pending save may display 3/3 and then roll back.
  const observe = useCallback(
    ({ today }: AppConfig, reload = false) => {
      const { date, items } = today;
      if (live.current && date !== live.current.date) update(null);
      if (reload && todayBatchComplete(items)) {
        if (live.current?.phase !== "continue") update({ date, phase: "rest" });
      } else if (live.current && items.some((item) => !item.done)) {
        update({ date, phase: "working" });
      }
    },
    [update],
  );

  const completed = (date: string, feedback: CompletionFeedback) => {
    const first = live.current?.date !== date;
    update({ date, phase: "rest" });
    if (first) setReward(feedback);
  };

  return {
    state,
    reward,
    setReward,
    observe,
    completed,
    clear: useCallback(() => update(null), [update]),
    resume: () => {
      if (state) update({ ...state, phase: "continue" });
    },
  };
}

// Wait for the delayed follow-up, any modal exit and the visible dashboard.
// The timer's completion, not the act of opening the view, supplies the reward.
export function useRestReward(
  ready: boolean,
  reward: CompletionFeedback | null,
  consume: (value: null) => void,
  show: SharedDeps["showCompletionFeedback"],
) {
  useEffect(() => {
    if (!ready || !reward) return;
    let delay: number;
    const play = () => {
      window.clearTimeout(delay);
      if (document.hidden) return;
      if (document.querySelector(".modalBackdrop")) {
        delay = window.setTimeout(play, 150);
        return;
      }
      consume(null);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) show(reward);
    };
    delay = window.setTimeout(play, 260);
    document.addEventListener("visibilitychange", play);
    return () => {
      window.clearTimeout(delay);
      document.removeEventListener("visibilitychange", play);
    };
  }, [ready, reward, consume, show]);
}
