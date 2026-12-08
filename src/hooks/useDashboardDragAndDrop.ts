import { useExternalFileDrop } from "./dnd/useExternalFileDrop";
import { useLauncherTileReorder } from "./dnd/useLauncherTileReorder";
import type { DashboardDragAndDropDeps } from "./dnd/shared";

export type { DashboardDragAndDropDeps } from "./dnd/shared";

// V164-A6: the file drop and the sidebar, Today, Next Step, wishlist and group pointer drag,
// moved out of App.tsx. The body is the same code in the same order; every input arrives in one
// deps object. V170 S1: the two parts live in dnd/; this hook calls both and returns the same object.
export function useDashboardDragAndDrop(deps: DashboardDragAndDropDeps) {
  const { closeImportDialog, handleDomDragOver, handleDomDrop, handleImported, openImportDialog } =
    useExternalFileDrop(deps);
  const {
    announceReorder,
    cancelInboxPointerDrag,
    cancelProjectPointerDrag,
    cancelSidebarGroupPointerDrag,
    cancelSidebarPointerDrag,
    cancelTodayPointerDrag,
    cancelWishlistGroupPointerDrag,
    finishInboxPointerDrag,
    finishProjectPointerDrag,
    finishSidebarGroupPointerDrag,
    finishSidebarPointerDrag,
    finishTodayPointerDrag,
    finishWishlistGroupPointerDrag,
    moveInboxItemByOffset,
    moveSidebarButtonByOffset,
    moveSidebarGroupByOffset,
    moveTodayItemByOffset,
    startInboxPointerDrag,
    startProjectPointerDrag,
    startSidebarGroupPointerDrag,
    startSidebarPointerDrag,
    startTodayPointerDrag,
    startWishlistGroupPointerDrag,
    toggleWishlistGroup,
    updateInboxPointerDrag,
    updateProjectPointerDrag,
    updateSidebarGroupPointerDrag,
    updateSidebarPointerDrag,
    updateTodayPointerDrag,
    updateWishlistGroupPointerDrag,
  } = useLauncherTileReorder(deps);

  return {
    announceReorder,
    cancelInboxPointerDrag,
    cancelProjectPointerDrag,
    cancelSidebarGroupPointerDrag,
    cancelSidebarPointerDrag,
    cancelTodayPointerDrag,
    cancelWishlistGroupPointerDrag,
    closeImportDialog,
    finishInboxPointerDrag,
    finishProjectPointerDrag,
    finishSidebarGroupPointerDrag,
    finishSidebarPointerDrag,
    finishTodayPointerDrag,
    finishWishlistGroupPointerDrag,
    handleDomDragOver,
    handleDomDrop,
    handleImported,
    moveInboxItemByOffset,
    moveSidebarButtonByOffset,
    moveSidebarGroupByOffset,
    moveTodayItemByOffset,
    openImportDialog,
    startInboxPointerDrag,
    startProjectPointerDrag,
    startSidebarGroupPointerDrag,
    startSidebarPointerDrag,
    startTodayPointerDrag,
    startWishlistGroupPointerDrag,
    toggleWishlistGroup,
    updateInboxPointerDrag,
    updateProjectPointerDrag,
    updateSidebarGroupPointerDrag,
    updateSidebarPointerDrag,
    updateTodayPointerDrag,
    updateWishlistGroupPointerDrag,
  };
}
