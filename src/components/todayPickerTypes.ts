import type { Dispatch, SetStateAction } from "react";
import type { ActiveTimer } from "../app/dashboardTypes";
import type { LauncherProject, TodayItem } from "../types";
import type { TodayCandidate } from "../todayCandidates";
import type { ExitPresenceAttributes } from "./ExitPresence";

export type TodayPickerDialogProps = {
  todayPickerDraftItems: TodayItem[];
  todayPickerDragIndex: number | null;
  todayPickerFilter: string;
  todayPickerPills: Array<{ key: string; label: string; color: string | null }>;
  todayPickerQuickProject: LauncherProject | undefined;
  todayPickerQuickText: string;
  todayPickerSaving: boolean;
  todayPickerVisibleNextSteps: TodayCandidate[];
  todayPickerVisibleWishlist: TodayCandidate[];
  setTodayPickerFilter: Dispatch<SetStateAction<string>>;
  setTodayPickerQuickText: Dispatch<SetStateAction<string>>;
  addTodayPickerQuickWish: () => void;
  moveTodayPickerItemToIndex: (index: number) => void;
  requestCloseTodayPicker: () => void;
  saveTodayPickerDraft: () => void;
  /** V164-A3: what the two row renderers need from the screen. */
  rows: {
    activeTimer: ActiveTimer | null;
    chooseTodayCandidate: (candidate: TodayCandidate, index?: number) => void;
    moveTodayPickerItem: (fromIndex: number, toIndex: number) => void;
    projectsById: Map<string, LauncherProject>;
    removeTodayPickerDraftItem: (index: number) => void;
    setTodayPickerDragIndex: Dispatch<SetStateAction<number | null>>;
    todayPickerCandidateSelected: (candidate: TodayCandidate) => boolean;
  };
  /** V164 (E1): attributes for the close motion; the backdrop is removed when it ends. */
  exitProps?: ExitPresenceAttributes;
};
