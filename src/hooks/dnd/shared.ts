import { type Dispatch, type SetStateAction } from "react";
import { type TodayCandidate } from "../../todayCandidates";
import type { PersistResult } from "../../app/saveQueue";
import type {
  ActiveTimer,
  ContextMenuState,
  DropDialogState,
  InboxDragPreview,
  InboxPointerDrag,
  ProjectDragPreview,
  ProjectPointerDrag,
  SidebarDragPreview,
  SidebarGroupDragPreview,
  SidebarGroupPointerDrag,
  SidebarPointerDrag,
  TodayDragPreview,
  TodayPointerDrag,
  ToastOptions,
  ToastTone,
  WishlistGroupDragPreview,
  WishlistGroupPointerDrag,
  WishlistGroupView,
} from "../../app/dashboardTypes";
import type { AppConfig, LauncherAction, LauncherProject, OverlayPage } from "../../types";

export type DashboardDragAndDropDeps = {
  actions: {
    addCandidateToToday: (candidate: TodayCandidate, insertionIndex?: number) => Promise<unknown>;
    /** V165 PR 2.7: a whole config that came back from the server, also a committed config. */
    commitServerConfig: (config: AppConfig) => void;
    isTimerActiveForSource: (sourceKeys: string[], projectId?: string) => boolean;
    persistConfig: (
      nextConfig: AppConfig,
      applySettingsAfterSave?: boolean,
      options?: { errorToastMessage?: string },
    ) => Promise<PersistResult>;
    promoteWishlistToProject: (wishlistId: string) => Promise<unknown>;
    removeProjectNextStep: (
      project: LauncherProject,
      choice: "return" | "delete",
    ) => Promise<unknown>;
    removeTodayItem: (sourceKey: string) => Promise<unknown>;
    runActions: (id: string, actions: LauncherAction[]) => Promise<void>;
    showToast: (tone: ToastTone, message: string, options?: ToastOptions) => void;
    sourceEditBlocked: (key: string, allowTodaySourceSync?: boolean) => boolean;
    sourceEditBlockReason: (key: string, allowTodaySourceSync?: boolean) => string | null;
    toggleGroupCollapsed: (groupName: string) => void;
    warnSourceEditBlocked: (key: string, allowTodaySourceSync?: boolean) => boolean;
  };
  refs: {
    activeTimerRef: { current: ActiveTimer | null };
    configRef: { current: AppConfig | null };
    dragPathsRef: { current: string[] };
    importOpenerRef: { current: HTMLElement | null };
    inboxPointerDragRef: { current: InboxPointerDrag | null };
    lastDropRef: { current: { signature: string; at: number } | null };
    mainScrollAreaRef: { current: HTMLDivElement | null };
    projectAutoScrollFrameRef: { current: number | null };
    projectAutoScrollSpeedRef: { current: number };
    projectPointerDragRef: { current: ProjectPointerDrag | null };
    sidebarGroupPointerDragRef: { current: SidebarGroupPointerDrag | null };
    sidebarPointerDragRef: { current: SidebarPointerDrag | null };
    todayPointerDragRef: { current: TodayPointerDrag | null };
    wishlistGroupPointerDragRef: { current: WishlistGroupPointerDrag | null };
  };
  setters: {
    setActionDragId: Dispatch<SetStateAction<string | null>>;
    setBuilderKind: Dispatch<SetStateAction<"file" | "folder" | "url" | null>>;
    setConfig: Dispatch<SetStateAction<AppConfig | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setDragActive: Dispatch<SetStateAction<boolean>>;
    setDropDraft: Dispatch<SetStateAction<DropDialogState | null>>;
    setImportDialogOpen: Dispatch<SetStateAction<boolean>>;
    setImportInitialError: Dispatch<SetStateAction<string | null>>;
    setImportInitialText: Dispatch<SetStateAction<string>>;
    setInboxPointerDrag: Dispatch<SetStateAction<InboxDragPreview | null>>;
    setJsonDrop: Dispatch<SetStateAction<"main" | "sidebar" | null>>;
    setOverlayPageDragId: Dispatch<SetStateAction<string | null>>;
    setProjectPointerDrag: Dispatch<SetStateAction<ProjectDragPreview | null>>;
    setReorderAnnouncement: Dispatch<SetStateAction<string>>;
    setSidebarGroupPointerDrag: Dispatch<SetStateAction<SidebarGroupDragPreview | null>>;
    setSidebarPointerDrag: Dispatch<SetStateAction<SidebarDragPreview | null>>;
    setTodayPointerDrag: Dispatch<SetStateAction<TodayDragPreview | null>>;
    setWishlistGroupPointerDrag: Dispatch<SetStateAction<WishlistGroupDragPreview | null>>;
    setWishlistGroupViews: Dispatch<SetStateAction<Record<string, WishlistGroupView>>>;
  };
  state: {
    config: AppConfig | null;
    groupNames: string[];
    overlayPages: OverlayPage[];
  };
};
