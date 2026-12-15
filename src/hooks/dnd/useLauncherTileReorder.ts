import { type PointerEvent } from "react";
import { DEFAULT_BUTTON_GROUP } from "../../constants";
import { SIDEBAR_DRAG_THRESHOLD_PX } from "../../app/constants";
import {
  draggedCardTopWithinTodayRemoveDropZone,
  inboxDropIndicator,
  inboxDropTargetFromPoint,
  isReorderBlockedTarget,
  pointWithinSelector,
  pointWithinTodayRemoveDropZone,
  projectDropIndicator,
  projectDropTargetFromPoint,
  sidebarDropTargetFromPoint,
  sidebarGroupDropTargetFromPoint,
  todayAdoptionDropTargetFromPoint,
  todayDropTargetFromPoint,
  wishlistGroupDropTargetFromPoint,
} from "../../app/dropTargets";
import {
  buttonGroupName,
  showButtonInSidebar,
  todaySourceKey,
  todayTimerSourceId,
  sidebarGroupNames,
} from "../../app/helpers";
import { reorderWishlistGroups, wishlistGroupKey } from "../../nextStepWishlist";
import { todayCandidateFromConfig } from "../../todayCandidates";
import type { InternalButtonDrag } from "../../app/dashboardTypes";
import type { LauncherButton } from "../../types";
import type { DashboardDragAndDropDeps } from "./shared";
import { capturePointer, releasePointer } from "../../app/pointerCapture";

/** Moving things inside the app: sidebar buttons and groups, today, projects, inbox and wishlist groups (pointer and keys). */
export function useLauncherTileReorder(deps: DashboardDragAndDropDeps) {
  const { actions, refs, setters, state } = deps;
  const {
    addCandidateToToday,
    isTimerActiveForSource,
    persistConfig,
    promoteWishlistToProject,
    removeProjectNextStep,
    removeTodayItem,
    runActions,
    showToast,
    sourceEditBlocked,
    sourceEditBlockReason,
    toggleGroupCollapsed,
    warnSourceEditBlocked,
  } = actions;
  const {
    activeTimerRef,
    configRef,
    inboxPointerDragRef,
    mainScrollAreaRef,
    projectAutoScrollFrameRef,
    projectAutoScrollSpeedRef,
    projectPointerDragRef,
    sidebarGroupPointerDragRef,
    sidebarPointerDragRef,
    todayPointerDragRef,
    wishlistGroupPointerDragRef,
  } = refs;
  const {
    setContextMenu,
    setInboxPointerDrag,
    setProjectPointerDrag,
    setReorderAnnouncement,
    setSidebarGroupPointerDrag,
    setSidebarPointerDrag,
    setTodayPointerDrag,
    setWishlistGroupPointerDrag,
    setWishlistGroupViews,
  } = setters;
  const { config } = state;
  const canStartDrag = (event: PointerEvent<HTMLElement>) => event.isPrimary &&
    !sidebarPointerDragRef.current && !sidebarGroupPointerDragRef.current &&
    !todayPointerDragRef.current && !projectPointerDragRef.current &&
    !inboxPointerDragRef.current && !wishlistGroupPointerDragRef.current;

  const moveButtonInSidebar = (
    draggedButtonId: string,
    targetGroupName: string,
    targetButtonId?: string,
    placement: "before" | "after" = "after",
  ) => {
    if (!config) return;
    if (targetButtonId === draggedButtonId) return;
    const draggedButton = config.buttons.find((button) => button.id === draggedButtonId);
    if (!draggedButton) return;

    const targetGroup = targetGroupName === DEFAULT_BUTTON_GROUP ? undefined : targetGroupName;
    const movedButton = { ...draggedButton, group: targetGroup };
    const withoutDragged = config.buttons.filter((button) => button.id !== draggedButtonId);
    const targetIndex = targetButtonId
      ? withoutDragged.findIndex((button) => button.id === targetButtonId)
      : -1;

    let insertIndex: number;
    if (targetIndex >= 0) {
      // The button goes where the line was drawn: above the target ("before") or below it.
      insertIndex = placement === "after" ? targetIndex + 1 : targetIndex;
    } else {
      const buttonsInGroup = withoutDragged
        .map((button, index) => ({ button, index }))
        .filter(({ button }) => buttonGroupName(button) === targetGroupName);
      const lastInGroup = buttonsInGroup[buttonsInGroup.length - 1];
      insertIndex = lastInGroup ? lastInGroup.index + 1 : withoutDragged.length;
    }

    const nextButtons = [...withoutDragged];
    nextButtons.splice(insertIndex, 0, movedButton);
    void persistConfig({ ...config, buttons: nextButtons });
  };

  const moveGroupInSidebar = (
    draggedGroupName: string,
    targetGroupName: string,
    placement: "before" | "after",
  ) => {
    if (!config || draggedGroupName === targetGroupName) return;

    const orderedGroups = sidebarGroupNames(config);
    const withoutDragged = orderedGroups.filter((name) => name !== draggedGroupName);
    const targetIndex = withoutDragged.indexOf(targetGroupName);
    if (targetIndex < 0) return;

    const insertIndex = placement === "after" ? targetIndex + 1 : targetIndex;
    const nextGroups = [...withoutDragged];
    nextGroups.splice(insertIndex, 0, draggedGroupName);
    void persistConfig({ ...config, groups: nextGroups });
  };

  const moveTodayItem = (
    draggedIndex: number,
    targetIndex: number,
    placement: "before" | "after",
  ) => {
    if (!config || draggedIndex === targetIndex) return;

    const draggedItem = config.today.items[draggedIndex];
    if (!draggedItem || !config.today.items[targetIndex]) return;

    const withoutDragged = config.today.items.filter((_, index) => index !== draggedIndex);
    let insertIndex = targetIndex;
    if (draggedIndex < targetIndex) {
      insertIndex -= 1;
    }
    if (placement === "after") {
      insertIndex += 1;
    }

    const items = [...withoutDragged];
    items.splice(insertIndex, 0, draggedItem);
    void persistConfig({ ...config, today: { ...config.today, items } });
  };

  const moveProject = (
    draggedProjectId: string,
    targetProjectId: string,
    placement: "before" | "after",
  ) => {
    if (!config || draggedProjectId === targetProjectId) return;

    const draggedProject = config.projects.find((project) => project.id === draggedProjectId);
    const draggedIndex = config.projects.findIndex((project) => project.id === draggedProjectId);
    const targetIndex = config.projects.findIndex((project) => project.id === targetProjectId);
    if (!draggedProject || draggedIndex < 0 || targetIndex < 0) return;

    const withoutDragged = config.projects.filter((project) => project.id !== draggedProjectId);
    let insertIndex = targetIndex;
    if (draggedIndex < targetIndex) {
      insertIndex -= 1;
    }
    if (placement === "after") {
      insertIndex += 1;
    }

    const projects = [...withoutDragged];
    projects.splice(insertIndex, 0, draggedProject);
    void persistConfig({ ...config, projects });
  };

  // The side a wishlist row lands on: after the row when moving down, before it when moving up.
  const inboxDropPlacement = (
    sourceIndex: number,
    target: { index: number; placement: "before" | "after" },
  ): "before" | "after" =>
    sourceIndex === target.index
      ? target.placement
      : sourceIndex < target.index
        ? "after"
        : "before";

  const moveInboxItem = (
    draggedIndex: number,
    targetIndex: number,
    placement: "before" | "after",
  ) => {
    if (!config || draggedIndex === targetIndex) return;
    const draggedItem = config.inbox[draggedIndex];
    const targetItem = config.inbox[targetIndex];
    if (!draggedItem || !targetItem) return;
    const projectIds = new Set(config.projects.map((project) => project.id));
    if (wishlistGroupKey(draggedItem, projectIds) !== wishlistGroupKey(targetItem, projectIds))
      return;

    const withoutDragged = config.inbox.filter((_, index) => index !== draggedIndex);
    let insertIndex = targetIndex;
    if (draggedIndex < targetIndex) insertIndex -= 1;
    if (placement === "after") insertIndex += 1;

    const inbox = [...withoutDragged];
    inbox.splice(insertIndex, 0, draggedItem);
    void persistConfig({ ...config, inbox });
  };

  const moveWishlistGroup = (
    draggedKey: string,
    targetKey: string,
    placement: "before" | "after",
  ) => {
    const current = configRef.current;
    if (!current || draggedKey === targetKey || draggedKey === "unassigned") return;
    const nextConfig = reorderWishlistGroups(
      current,
      draggedKey,
      targetKey,
      targetKey === "unassigned" ? "before" : placement,
    );
    if (nextConfig === current) return;
    void persistConfig(nextConfig);
  };

  const announceReorder = (label: string, position: number) => {
    setReorderAnnouncement(`「${label}」を${position}番目へ移動しました`);
  };

  const focusAfterReorder = (focusTarget: () => void) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(focusTarget);
    });
  };

  const moveSidebarButtonByOffset = async (buttonId: string, offset: -1 | 1) => {
    if (!config) return;
    const button = config.buttons.find((item) => item.id === buttonId);
    if (!button || !showButtonInSidebar(button)) return;
    const groupName = buttonGroupName(button);
    const groupButtons = config.buttons.filter(
      (item) => showButtonInSidebar(item) && buttonGroupName(item) === groupName,
    );
    const index = groupButtons.findIndex((item) => item.id === buttonId);
    const target = groupButtons[index + offset];
    if (index < 0 || !target) return;

    const withoutButton = config.buttons.filter((item) => item.id !== buttonId);
    const targetIndex = withoutButton.findIndex((item) => item.id === target.id);
    if (targetIndex < 0) return;
    const nextButtons = [...withoutButton];
    nextButtons.splice(targetIndex + (offset === 1 ? 1 : 0), 0, button);

    if ((await persistConfig({ ...config, buttons: nextButtons })) !== "ok") return;
    announceReorder(button.label, index + offset + 1);
    focusAfterReorder(() => {
      const wrapper = Array.from(
        document.querySelectorAll<HTMLElement>("[data-sidebar-button-id]"),
      ).find((element) => element.dataset.sidebarButtonId === buttonId);
      wrapper?.querySelector<HTMLButtonElement>(".quickButton")?.focus();
    });
  };

  const moveSidebarGroupByOffset = async (groupName: string, offset: -1 | 1) => {
    if (!config) return;
    const groups = sidebarGroupNames(config);
    const index = groups.indexOf(groupName);
    const target = groups[index + offset];
    if (index < 0 || !target) return;
    const nextGroups = [...groups];
    [nextGroups[index], nextGroups[index + offset]] = [target, groupName];

    if ((await persistConfig({ ...config, groups: nextGroups })) !== "ok") return;
    announceReorder(groupName, index + offset + 1);
    focusAfterReorder(() => {
      const header = Array.from(
        document.querySelectorAll<HTMLButtonElement>("button[data-sidebar-group-name]"),
      ).find((element) => element.dataset.sidebarGroupName === groupName);
      header?.focus();
    });
  };

  const moveTodayItemByOffset = async (index: number, offset: -1 | 1) => {
    if (!config) return;
    const targetIndex = index + offset;
    const item = config.today.items[index];
    const target = config.today.items[targetIndex];
    if (!item || !target) return;
    const items = [...config.today.items];
    [items[index], items[targetIndex]] = [target, item];

    if ((await persistConfig({ ...config, today: { ...config.today, items } })) !== "ok") return;
    announceReorder(item.text || "未入力", targetIndex + 1);
    focusAfterReorder(() => {
      document.querySelector<HTMLElement>(`[data-today-index="${targetIndex}"]`)?.focus();
    });
  };

  const moveInboxItemByOffset = async (index: number, offset: -1 | 1) => {
    if (!config) return;
    const item = config.inbox[index];
    if (!item) return;
    const projectIds = new Set(config.projects.map((project) => project.id));
    const key = wishlistGroupKey(item, projectIds);
    const groupIndexes = config.inbox.flatMap((candidate, candidateIndex) =>
      wishlistGroupKey(candidate, projectIds) === key ? [candidateIndex] : [],
    );
    const groupIndex = groupIndexes.indexOf(index);
    const targetIndex = groupIndexes[groupIndex + offset];
    const target = targetIndex === undefined ? undefined : config.inbox[targetIndex];
    if (targetIndex === undefined || !target) return;
    const inbox = [...config.inbox];
    [inbox[index], inbox[targetIndex]] = [target, item];

    if ((await persistConfig({ ...config, inbox })) !== "ok") return;
    setContextMenu(null);
    announceReorder(item.text, targetIndex + 1);
    focusAfterReorder(() => {
      document.querySelector<HTMLElement>(`[data-inbox-index="${targetIndex}"]`)?.focus();
    });
  };

  const startSidebarPointerDrag = (
    event: PointerEvent<HTMLButtonElement>,
    drag: InternalButtonDrag,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canStartDrag(event) || !capturePointer(event.currentTarget, event.pointerId)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    sidebarPointerDragRef.current = {
      ...drag,
      pointerId: event.pointerId,
      captureTarget: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      hasMoved: false,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const updateSidebarPointerDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = sidebarPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.hasMoved && distance >= SIDEBAR_DRAG_THRESHOLD_PX) drag.hasMoved = true;
    if (drag.hasMoved) {
      const target = sidebarDropTargetFromPoint(event.clientX, event.clientY, drag.id);
      setSidebarPointerDrag({
        id: drag.id,
        group: drag.group,
        pointerX: event.clientX,
        pointerY: event.clientY,
        offsetX: drag.offsetX,
        offsetY: drag.offsetY,
        width: drag.width,
        height: drag.height,
        placement: target?.placement,
        targetIndicator: target?.indicator,
        targetButtonId: target?.buttonId,
        targetGroupName: target?.groupName,
      });
    }
  };

  const finishSidebarPointerDrag = (
    event: PointerEvent<HTMLButtonElement>,
    button: LauncherButton,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const drag = sidebarPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    sidebarPointerDragRef.current = null;
    setSidebarPointerDrag(null);

    if (!drag.hasMoved) {
      void runActions(button.id, button.actions);
      return;
    }

    const target = sidebarDropTargetFromPoint(event.clientX, event.clientY, drag.id);
    if (!target || target.buttonId === drag.id) return;
    moveButtonInSidebar(drag.id, target.groupName, target.buttonId, target.placement);
  };

  const cancelSidebarPointerDrag = (event?: PointerEvent<HTMLElement>) => {
    const drag = sidebarPointerDragRef.current;
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    sidebarPointerDragRef.current = null;
    setSidebarPointerDrag(null);
  };

  const startSidebarGroupPointerDrag = (
    event: PointerEvent<HTMLButtonElement>,
    groupName: string,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canStartDrag(event) || !capturePointer(event.currentTarget, event.pointerId)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    sidebarGroupPointerDragRef.current = {
      group: groupName,
      pointerId: event.pointerId,
      captureTarget: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      hasMoved: false,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const updateSidebarGroupPointerDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = sidebarGroupPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.hasMoved && distance >= SIDEBAR_DRAG_THRESHOLD_PX) drag.hasMoved = true;
    if (drag.hasMoved) {
      const target = sidebarGroupDropTargetFromPoint(event.clientX, event.clientY);
      setSidebarGroupPointerDrag({
        group: drag.group,
        pointerX: event.clientX,
        pointerY: event.clientY,
        offsetX: drag.offsetX,
        offsetY: drag.offsetY,
        width: drag.width,
        height: drag.height,
        targetGroupName: target?.groupName,
        placement: target?.placement,
      });
    }
  };

  const finishSidebarGroupPointerDrag = (
    event: PointerEvent<HTMLButtonElement>,
    groupName: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const drag = sidebarGroupPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    sidebarGroupPointerDragRef.current = null;
    setSidebarGroupPointerDrag(null);

    if (!drag.hasMoved) {
      toggleGroupCollapsed(groupName);
      return;
    }

    const target = sidebarGroupDropTargetFromPoint(event.clientX, event.clientY);
    if (!target) return;
    moveGroupInSidebar(drag.group, target.groupName, target.placement);
  };

  const cancelSidebarGroupPointerDrag = (event?: PointerEvent<HTMLElement>) => {
    const drag = sidebarGroupPointerDragRef.current;
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    sidebarGroupPointerDragRef.current = null;
    setSidebarGroupPointerDrag(null);
  };

  // v2.0.1 R2 (敵対的レビュー H-18): where the dragged row is now, found by its key on the same day;
  // -1 when it is gone or the day changed (the drag then does nothing).
  const todayDragIndexNow = (drag: { sourceKey: string; date: string }) => {
    const current = configRef.current;
    if (!current || current.today.date !== drag.date) return -1;
    return current.today.items.findIndex(
      (item, itemIndex) => todaySourceKey(item, itemIndex) === drag.sourceKey,
    );
  };

  const startTodayPointerDrag = (event: PointerEvent<HTMLElement>, index: number) => {
    if (event.button !== 0 || isReorderBlockedTarget(event.target)) return;
    const startConfig = configRef.current;
    const startItem = startConfig?.today.items[index];
    if (!startConfig || !startItem) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canStartDrag(event) || !capturePointer(event.currentTarget, event.pointerId)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    todayPointerDragRef.current = {
      index,
      sourceKey: todaySourceKey(startItem, index),
      date: startConfig.today.date,
      pointerId: event.pointerId,
      captureTarget: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      hasMoved: false,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const updateTodayPointerDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = todayPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.hasMoved && distance >= SIDEBAR_DRAG_THRESHOLD_PX) drag.hasMoved = true;
    if (!drag.hasMoved) return;

    const indexNow = todayDragIndexNow(drag);
    if (indexNow < 0) {
      cancelTodayPointerDrag();
      return;
    }
    drag.index = indexNow;
    const current = configRef.current;
    const item = current?.today.items[drag.index];
    const removeEligible = Boolean(
      item && activeTimerRef.current?.sourceId !== todayTimerSourceId(item, drag.index),
    );
    const removeTargetActive =
      removeEligible &&
      (pointWithinTodayRemoveDropZone(event.clientX, event.clientY) ||
        draggedCardTopWithinTodayRemoveDropZone(
          event.clientX,
          event.clientY,
          drag.offsetX,
          drag.offsetY,
          drag.width,
        ));
    const target = todayDropTargetFromPoint(event.clientX, event.clientY);
    setTodayPointerDrag({
      index: drag.index,
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: drag.offsetX,
      offsetY: drag.offsetY,
      width: drag.width,
      height: drag.height,
      removeEligible,
      removeTargetActive,
      targetIndex: target?.index,
      placement: target?.placement,
      targetIndicator: target && target.index !== drag.index ? target.indicator : undefined,
    });
  };

  const finishTodayPointerDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = todayPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    const indexNow = drag ? todayDragIndexNow(drag) : -1;
    if (drag && indexNow < 0) {
      todayPointerDragRef.current = null;
      setTodayPointerDrag(null);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (drag) drag.index = indexNow;
    const current = configRef.current;
    const item = current?.today.items[drag?.index ?? -1];
    const sourceKey = item && drag ? todaySourceKey(item, drag.index) : null;
    const removeDrop =
      Boolean(
        item &&
        drag?.hasMoved &&
        activeTimerRef.current?.sourceId !== todayTimerSourceId(item, drag.index),
      ) &&
      (pointWithinTodayRemoveDropZone(event.clientX, event.clientY) ||
        draggedCardTopWithinTodayRemoveDropZone(
          event.clientX,
          event.clientY,
          drag?.offsetX ?? 0,
          drag?.offsetY ?? 0,
          drag?.width ?? 0,
        ));
    todayPointerDragRef.current = null;
    setTodayPointerDrag(null);

    event.preventDefault();
    event.stopPropagation();
    if (!drag.hasMoved) return;
    if (removeDrop && sourceKey) {
      void removeTodayItem(sourceKey);
      return;
    }

    const target = todayDropTargetFromPoint(event.clientX, event.clientY);
    if (!target) return;
    moveTodayItem(drag.index, target.index, target.placement);
  };

  const cancelTodayPointerDrag = (event?: PointerEvent<HTMLElement>) => {
    const drag = todayPointerDragRef.current;
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    todayPointerDragRef.current = null;
    setTodayPointerDrag(null);
  };

  const stopProjectAutoScroll = () => {
    projectAutoScrollSpeedRef.current = 0;
    if (projectAutoScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(projectAutoScrollFrameRef.current);
      projectAutoScrollFrameRef.current = null;
    }
  };

  const continueProjectAutoScroll = () => {
    const scrollArea = mainScrollAreaRef.current;
    const speed = projectAutoScrollSpeedRef.current;
    if (!scrollArea || speed === 0) {
      projectAutoScrollFrameRef.current = null;
      return;
    }

    scrollArea.scrollTop += speed;
    projectAutoScrollFrameRef.current = window.requestAnimationFrame(continueProjectAutoScroll);
  };

  const updateProjectAutoScroll = (clientY: number) => {
    const scrollArea = mainScrollAreaRef.current;
    if (!scrollArea) return;

    const rect = scrollArea.getBoundingClientRect();
    if (clientY < rect.top || clientY > rect.bottom) {
      stopProjectAutoScroll();
      return;
    }
    const edgeSize = Math.min(72, rect.height * 0.2);
    let speed = 0;
    if (clientY < rect.top + edgeSize) {
      speed = -Math.max(4, Math.ceil((rect.top + edgeSize - clientY) / 4));
    } else if (clientY > rect.bottom - edgeSize) {
      speed = Math.max(4, Math.ceil((clientY - (rect.bottom - edgeSize)) / 4));
    }
    projectAutoScrollSpeedRef.current = Math.max(-18, Math.min(18, speed));

    if (projectAutoScrollSpeedRef.current === 0) {
      stopProjectAutoScroll();
    } else if (projectAutoScrollFrameRef.current === null) {
      projectAutoScrollFrameRef.current = window.requestAnimationFrame(continueProjectAutoScroll);
    }
  };

  const resolveProjectDropPlacement = (
    draggedId: string,
    target: { id: string; placement: "before" | "after" },
  ) => {
    const draggedIndex = config?.projects.findIndex((project) => project.id === draggedId) ?? -1;
    const targetIndex = config?.projects.findIndex((project) => project.id === target.id) ?? -1;
    if (draggedIndex < 0 || targetIndex < 0 || draggedIndex === targetIndex) {
      return target.placement;
    }
    return draggedIndex < targetIndex ? "after" : "before";
  };

  const startProjectPointerDrag = (event: PointerEvent<HTMLElement>, projectId: string) => {
    if (event.button !== 0 || isReorderBlockedTarget(event.target)) return;
    const current = configRef.current;
    if (!current) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canStartDrag(event) || !capturePointer(event.currentTarget, event.pointerId)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    projectPointerDragRef.current = {
      id: projectId,
      sourceKey: `project:${projectId}`,
      origin: "nextStep",
      dayKey: current.today.date,
      pointerId: event.pointerId,
      captureTarget: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      hasMoved: false,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const updateProjectPointerDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = projectPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.hasMoved && distance >= SIDEBAR_DRAG_THRESHOLD_PX) {
      drag.hasMoved = true;
    }
    if (drag.hasMoved) {
      const overWishlist = pointWithinSelector(event.clientX, event.clientY, ".wishlistTab");
      const overToday = pointWithinSelector(event.clientX, event.clientY, ".focusBand");
      const current = configRef.current;
      const project = current?.projects.find((candidate) => candidate.id === drag.id);
      const candidate = current ? todayCandidateFromConfig(current, drag.sourceKey) : undefined;
      const matchingSourceKeys = candidate
        ? new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])])
        : new Set<string>();
      const todayGuidanceActive = Boolean(
        candidate &&
        current &&
        current.today.date === drag.dayKey &&
        !current.today.items.some((item, index) =>
          matchingSourceKeys.has(todaySourceKey(item, index)),
        ) &&
        !isTimerActiveForSource(
          [candidate.sourceKey, ...(candidate.sourceAliases ?? [])],
          candidate.projectId,
        ),
      );
      const todayTarget = todayGuidanceActive
        ? todayAdoptionDropTargetFromPoint(event.clientX, event.clientY)
        : null;
      const wishlistEligible = Boolean(
        project?.nextStep?.text.trim() && !sourceEditBlocked(drag.sourceKey),
      );
      const target =
        overWishlist || overToday ? null : projectDropTargetFromPoint(event.clientX, event.clientY);
      const placement = target ? resolveProjectDropPlacement(drag.id, target) : undefined;
      setProjectPointerDrag({
        rowLeft: pointWithinSelector(event.clientX, event.clientY, "#list")
          ? event.currentTarget.getBoundingClientRect().left
          : undefined,
        id: drag.id,
        pointerX: event.clientX,
        pointerY: event.clientY,
        offsetX: drag.offsetX,
        offsetY: drag.offsetY,
        width: drag.width,
        height: drag.height,
        targetId: todayTarget ? undefined : target?.id,
        placement: todayTarget ? undefined : placement,
        targetIndicator:
          !todayTarget && target && target.id !== drag.id && placement
            ? projectDropIndicator(target.id, placement)
            : undefined,
        wishlistTarget: overWishlist && wishlistEligible,
        wishlistEligible,
        todayTargetIndex: todayTarget?.insertionIndex,
        todayTargetIndicator: todayTarget?.indicator,
        todayGuidanceActive,
      });
      updateProjectAutoScroll(event.clientY);
    }
  };

  const finishProjectPointerDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = projectPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    projectPointerDragRef.current = null;
    setProjectPointerDrag(null);
    stopProjectAutoScroll();

    event.preventDefault();
    event.stopPropagation();
    if (!drag.hasMoved) return;

    const current = configRef.current;
    const candidate = current ? todayCandidateFromConfig(current, drag.sourceKey) : undefined;
    const matchingSourceKeys = candidate
      ? new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])])
      : new Set<string>();
    const todayTarget = todayAdoptionDropTargetFromPoint(event.clientX, event.clientY);
    const canAdoptToday = Boolean(
      candidate &&
      current &&
      current.today.date === drag.dayKey &&
      !current.today.items.some((item, index) =>
        matchingSourceKeys.has(todaySourceKey(item, index)),
      ) &&
      !isTimerActiveForSource(
        [candidate.sourceKey, ...(candidate.sourceAliases ?? [])],
        candidate.projectId,
      ),
    );
    if (candidate && todayTarget && canAdoptToday) {
      void addCandidateToToday(candidate, todayTarget.insertionIndex);
      return;
    }
    if (pointWithinSelector(event.clientX, event.clientY, ".focusBand")) return;

    if (pointWithinSelector(event.clientX, event.clientY, ".wishlistTab")) {
      const project = configRef.current?.projects.find((candidate) => candidate.id === drag.id);
      if (project?.nextStep?.text.trim() && !sourceEditBlocked(drag.sourceKey)) {
        void removeProjectNextStep(project, "return");
      } else if (project?.nextStep?.text.trim()) {
        warnSourceEditBlocked(drag.sourceKey);
      }
      return;
    }

    const target = projectDropTargetFromPoint(event.clientX, event.clientY);
    if (!target) return;
    moveProject(drag.id, target.id, resolveProjectDropPlacement(drag.id, target));
  };

  const cancelProjectPointerDrag = (event?: PointerEvent<HTMLElement>) => {
    const drag = projectPointerDragRef.current;
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    if (!projectPointerDragRef.current) return;
    projectPointerDragRef.current = null;
    setProjectPointerDrag(null);
    stopProjectAutoScroll();
  };

  const startInboxPointerDrag = (event: PointerEvent<HTMLDivElement>, index: number) => {
    if (event.button !== 0 || isReorderBlockedTarget(event.target)) return;
    const current = configRef.current;
    const item = current?.inbox[index];
    if (!current || !item?.id) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canStartDrag(event) || !capturePointer(event.currentTarget, event.pointerId)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    inboxPointerDragRef.current = {
      index,
      sourceKey: `wishlist:${item.id}`,
      origin: "wishlist",
      dayKey: current.today.date,
      pointerId: event.pointerId,
      captureTarget: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      hasMoved: false,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const updateInboxPointerDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = inboxPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const current = configRef.current;
    const sourceId = drag.sourceKey.slice("wishlist:".length);
    const sourceIndex = current?.inbox.findIndex((item) => item.id === sourceId) ?? -1;
    if (sourceIndex < 0) {
      cancelInboxPointerDrag();
      return;
    }
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.hasMoved && distance >= SIDEBAR_DRAG_THRESHOLD_PX) drag.hasMoved = true;
    if (!drag.hasMoved) return;

    const sourceItem = current?.inbox[sourceIndex];
    const sourceEditable = Boolean(
      sourceItem?.id && !sourceEditBlocked(`wishlist:${sourceItem.id}`),
    );
    const sourceProject = sourceItem?.projectId
      ? current?.projects.find((project) => project.id === sourceItem.projectId)
      : undefined;
    const candidate = current ? todayCandidateFromConfig(current, drag.sourceKey) : undefined;
    const matchingSourceKeys = candidate
      ? new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])])
      : new Set<string>();
    const todayGuidanceActive = Boolean(
      candidate &&
      current &&
      current.today.date === drag.dayKey &&
      !current.today.items.some((item, index) =>
        matchingSourceKeys.has(todaySourceKey(item, index)),
      ) &&
      !isTimerActiveForSource(
        [candidate.sourceKey, ...(candidate.sourceAliases ?? [])],
        candidate.projectId,
      ),
    );
    const todayTarget = todayGuidanceActive
      ? todayAdoptionDropTargetFromPoint(event.clientX, event.clientY)
      : null;
    const nextStepEligible = Boolean(
      sourceEditable && sourceProject && !sourceEditBlocked(`project:${sourceProject.id}`),
    );
    const nextStepTargetProjectId =
      nextStepEligible && pointWithinSelector(event.clientX, event.clientY, ".projectsTab")
        ? sourceProject?.id
        : undefined;
    const candidateTarget =
      nextStepTargetProjectId || todayTarget
        ? null
        : inboxDropTargetFromPoint(event.clientX, event.clientY);
    const projectIds = new Set((current?.projects ?? []).map((project) => project.id));
    const targetItem = candidateTarget ? current?.inbox[candidateTarget.index] : undefined;
    const target =
      sourceItem &&
      targetItem &&
      wishlistGroupKey(sourceItem, projectIds) === wishlistGroupKey(targetItem, projectIds)
        ? candidateTarget
        : null;
    // v2.0.1 R2 (敵対的レビュー M-32): the line shows the side the drop really uses (the same rule
    // as the finish below and as the projects); before, it could show the other side of the row.
    const placement = target ? inboxDropPlacement(sourceIndex, target) : undefined;
    setInboxPointerDrag({
      rowLeft: pointWithinSelector(event.clientX, event.clientY, "#list")
        ? event.currentTarget.getBoundingClientRect().left
        : undefined,
      index: sourceIndex,
      sourceKey: drag.sourceKey,
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: drag.offsetX,
      offsetY: drag.offsetY,
      width: drag.width,
      height: drag.height,
      targetIndex: todayTarget ? undefined : target?.index,
      placement: todayTarget ? undefined : placement,
      targetIndicator:
        !todayTarget && target && placement && target.index !== drag.index
          ? (inboxDropIndicator(target.index, placement) ?? target.indicator)
          : undefined,
      nextStepEligible,
      nextStepTargetProjectId,
      todayTargetIndex: todayTarget?.insertionIndex,
      todayTargetIndicator: todayTarget?.indicator,
      todayGuidanceActive,
    });
    updateProjectAutoScroll(event.clientY);
  };

  const finishInboxPointerDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = inboxPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    inboxPointerDragRef.current = null;
    setInboxPointerDrag(null);
    event.preventDefault();
    event.stopPropagation();
    if (!drag.hasMoved) return;

    stopProjectAutoScroll();

    const current = configRef.current;
    const sourceIndex =
      current?.inbox.findIndex((item) => item.id === drag.sourceKey.slice("wishlist:".length)) ??
      -1;
    if (sourceIndex < 0) return;
    const sourceItem = current?.inbox[sourceIndex];
    const candidate = current ? todayCandidateFromConfig(current, drag.sourceKey) : undefined;
    const matchingSourceKeys = candidate
      ? new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])])
      : new Set<string>();
    const todayTarget = todayAdoptionDropTargetFromPoint(event.clientX, event.clientY);
    const canAdoptToday = Boolean(
      candidate &&
      current &&
      current.today.date === drag.dayKey &&
      !current.today.items.some((item, index) =>
        matchingSourceKeys.has(todaySourceKey(item, index)),
      ) &&
      !isTimerActiveForSource(
        [candidate.sourceKey, ...(candidate.sourceAliases ?? [])],
        candidate.projectId,
      ),
    );
    if (candidate && todayTarget && canAdoptToday) {
      void addCandidateToToday(candidate, todayTarget.insertionIndex);
      return;
    }
    if (pointWithinSelector(event.clientX, event.clientY, ".focusBand")) return;
    const sourceProject = sourceItem?.projectId
      ? current?.projects.find((project) => project.id === sourceItem.projectId)
      : undefined;
    const overNextStep = pointWithinSelector(event.clientX, event.clientY, ".projectsTab");
    if (
      overNextStep &&
      sourceItem?.id &&
      sourceProject &&
      !sourceEditBlocked(`wishlist:${sourceItem.id}`) &&
      !sourceEditBlocked(`project:${sourceProject.id}`)
    ) {
      void promoteWishlistToProject(sourceItem.id);
      return;
    }
    if (overNextStep) {
      const blockReason = sourceItem?.id
        ? (sourceEditBlockReason(`wishlist:${sourceItem.id}`) ??
          (sourceProject ? sourceEditBlockReason(`project:${sourceProject.id}`) : null))
        : null;
      showToast("warn", blockReason ?? "このやりたいことは次の一手へ移動できません");
      return;
    }
    const target = inboxDropTargetFromPoint(event.clientX, event.clientY);
    if (!target) return;
    moveInboxItem(sourceIndex, target.index, inboxDropPlacement(sourceIndex, target));
  };

  const cancelInboxPointerDrag = (event?: PointerEvent<HTMLElement>) => {
    const drag = inboxPointerDragRef.current;
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    if (!inboxPointerDragRef.current) return;
    inboxPointerDragRef.current = null;
    setInboxPointerDrag(null);
    stopProjectAutoScroll();
  };

  const toggleWishlistGroup = (key: string) => {
    setWishlistGroupViews((current) => ({
      ...current,
      [key]: {
        ...current[key],
        collapsed: !current[key]?.collapsed,
      },
    }));
  };

  const startWishlistGroupPointerDrag = (
    event: PointerEvent<HTMLElement>,
    key: string,
    name: string,
  ) => {
    if (event.button !== 0 || key === "unassigned") return;
    const header = (event.target as Element).closest<HTMLElement>(".wishlistGroupHeader");
    if (!header || !event.currentTarget.contains(header)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canStartDrag(event) || !capturePointer(event.currentTarget, event.pointerId)) return;
    const rect = header.getBoundingClientRect();
    wishlistGroupPointerDragRef.current = {
      key,
      name,
      pointerId: event.pointerId,
      captureTarget: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      hasMoved: false,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const updateWishlistGroupPointerDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = wishlistGroupPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.hasMoved && distance >= SIDEBAR_DRAG_THRESHOLD_PX) drag.hasMoved = true;
    if (!drag.hasMoved) return;
    const target = wishlistGroupDropTargetFromPoint(event.clientX, event.clientY);
    setWishlistGroupPointerDrag({
      key: drag.key,
      name: drag.name,
      pointerX: event.clientX,
      pointerY: event.clientY,
      offsetX: drag.offsetX,
      offsetY: drag.offsetY,
      width: drag.width,
      height: drag.height,
      targetKey: target?.key,
      placement: target?.placement,
      targetIndicator: target && target.key !== drag.key ? target.indicator : undefined,
    });
    updateProjectAutoScroll(event.clientY);
  };

  const finishWishlistGroupPointerDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = wishlistGroupPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    wishlistGroupPointerDragRef.current = null;
    setWishlistGroupPointerDrag(null);
    stopProjectAutoScroll();
    event.preventDefault();
    event.stopPropagation();
    if (!drag.hasMoved) {
      toggleWishlistGroup(drag.key);
      return;
    }
    const target = wishlistGroupDropTargetFromPoint(event.clientX, event.clientY);
    if (target && target.key !== drag.key) {
      moveWishlistGroup(drag.key, target.key, target.placement);
    }
  };

  const cancelWishlistGroupPointerDrag = (event?: PointerEvent<HTMLElement>) => {
    const drag = wishlistGroupPointerDragRef.current;
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    releasePointer(drag.captureTarget, drag.pointerId);
    wishlistGroupPointerDragRef.current = null;
    setWishlistGroupPointerDrag(null);
    stopProjectAutoScroll();
  };

  return {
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
  };
}
