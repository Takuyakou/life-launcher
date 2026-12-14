const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

function available(container: Element): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      // In the source tablist only the selected tab participates in the
      // vertical route. Left/Right is handled by DashboardList itself.
      !element.matches('.sourceTabs [role="tab"][tabindex="-1"]') &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== "hidden" &&
      !element.closest('[aria-hidden="true"], [inert]'),
  );
}

function focus(target: HTMLElement | undefined, event: KeyboardEvent): boolean {
  if (!target) return false;
  event.preventDefault();
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

function step(container: Element, current: HTMLElement, offset: number, event: KeyboardEvent) {
  const items = available(container);
  const index = items.indexOf(current);
  return focus(items[index + offset], event);
}

// Settings dialog fields: arrows always move focus ("navigating"); Enter, a click or typing starts
// "editing", where the field behaves natively. Enter commits, Esc restores the value from before.
const SETTINGS = ".settingsDialog";
const FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([readonly])';
let editing: { input: HTMLInputElement; original: string } | null = null;

const isEditing = (element: Element | null) =>
  element !== null && editing?.input === element && element.isConnected;

function startEditing(input: HTMLInputElement, selectAll: boolean) {
  editing = { input, original: input.value };
  input.dataset.editing = "true";
  if (selectAll) input.select();
}

function stopEditing(revert: boolean) {
  if (!editing) return;
  const { input, original } = editing;
  editing = null;
  delete input.dataset.editing;
  if (revert && input.value !== original) {
    // The native setter plus an input event reaches React's onChange for a controlled input.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, original);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

function settingsFieldKey(event: KeyboardEvent) {
  const input = document.activeElement;
  if (
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    !(input instanceof HTMLInputElement) ||
    !input.closest(SETTINGS)
  ) return;
  if (input.matches(FIELD)) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (isEditing(input)) stopEditing(false);
      else startEditing(input, true);
    } else if (event.key === "Escape" && isEditing(input)) {
      event.preventDefault();
      event.stopPropagation();
      stopEditing(true);
    }
  } else if (event.key === "Enter" && !event.repeat && (input.type === "checkbox" || input.type === "radio")) {
    event.preventDefault();
    input.click();
  }
}

// V170 X3: the element that last had the focus inside each dialog. A click on an empty spot puts
// the focus on the dialog itself; the next arrow key goes back there instead of to the first
// button (the close ×) or nowhere.
const lastFocusInDialog = new WeakMap<HTMLElement, HTMLElement>();

function rememberDialogFocus(event: FocusEvent) {
  const element = event.target;
  if (!(element instanceof HTMLElement)) return;
  const dialog = element.closest<HTMLElement>('[role="dialog"][aria-modal="true"]');
  if (dialog && dialog !== element) lastFocusInDialog.set(dialog, element);
}

function focusBackInDialog(surface: HTMLElement, event: KeyboardEvent) {
  const items = available(surface);
  const last = lastFocusInDialog.get(surface);
  if (last && items.includes(last)) return focus(last, event);
  const section = surface.querySelector(".settingsSection:not(.settingsSection--hidden)");
  return focus((section ? available(section)[0] : undefined) ?? items[0], event);
}

export function installSettingsFieldEditing(): () => void {
  const target = (event: Event) => (event.target instanceof HTMLInputElement ? event.target : null);
  // Typing or clicking a field edits it too; beforeinput still sees the value from before the change.
  const onEdit = (event: Event) => {
    const input = target(event);
    if (input?.closest(SETTINGS) && input.matches(FIELD) && !isEditing(input)) startEditing(input, false);
  };
  const onFocusOut = (event: Event) => {
    if (isEditing(target(event))) stopEditing(false);
  };
  document.addEventListener("keydown", settingsFieldKey);
  document.addEventListener("beforeinput", onEdit, true);
  document.addEventListener("pointerdown", onEdit, true);
  document.addEventListener("focusout", onFocusOut, true);
  document.addEventListener("focusin", rememberDialogFocus, true);
  return () => {
    document.removeEventListener("focusin", rememberDialogFocus, true);
    document.removeEventListener("keydown", settingsFieldKey);
    document.removeEventListener("beforeinput", onEdit, true);
    document.removeEventListener("pointerdown", onEdit, true);
    document.removeEventListener("focusout", onFocusOut, true);
  };
}

export function navigateAppArrow(event: KeyboardEvent, captureActive: boolean): void {
  if (
    captureActive ||
    event.isComposing ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)
  ) return;
  const current = document.activeElement;
  if (!(current instanceof HTMLElement)) return;
  const settingsInput =
    current instanceof HTMLInputElement && current.closest(SETTINGS) !== null && !isEditing(current);
  if (!settingsInput && current.matches('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]')) return;
  if (current.closest('[role="menu"]:not([data-exiting="true"])')) return;

  const modals = Array.from(
    document.querySelectorAll<HTMLElement>(
      '.modalBackdrop:not([data-exiting="true"]) [role="dialog"][aria-modal="true"]',
    ),
  );
  const modal = modals[modals.length - 1];
  const timer = document.querySelector<HTMLElement>(
    '.expandedTimerBackdrop:not([data-exiting="true"]) .expandedTimer[role="dialog"]',
  );
  const surface = modal ?? timer;
  if (surface) {
    if (!surface.contains(current)) {
      const first = surface.querySelector<HTMLElement>('.settingsTabs [role="tab"]') ?? available(surface)[0];
      focus(first, event);
      return;
    }
    if (current === surface) {
      focusBackInDialog(surface, event);
      return;
    }
    // A number field or radio would otherwise change its value or caret on an arrow key.
    if (settingsInput) event.preventDefault();
    const tab = current.closest<HTMLElement>('.settingsTabs [role="tab"]');
    if (tab && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const tabs = available(tab.closest('.settingsTabs')!);
      const next = tabs[tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1)];
      if (next && focus(next, event)) next.click();
      return;
    }
    if (tab && event.key === "ArrowDown") {
      focus(available(surface.querySelector('.settingsSection:not(.settingsSection--hidden)') ?? surface)[0], event);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      // P97-02 E: 節の一番上の項目で ↑ を押したら、画面の中の一つ前の部品ではなく、
      // いま選んでいるタブへ戻す（タブで ↓ を押すと節の一番上へ移るのと対にする）。
      if (event.key === "ArrowUp") {
        const section = current.closest<HTMLElement>(".settingsSection:not(.settingsSection--hidden)");
        const selectedTab = surface.querySelector<HTMLElement>(
          '.settingsTabs [role="tab"][aria-selected="true"]',
        );
        if (section && selectedTab) {
          const items = available(section);
          if (items.indexOf(current) <= 0) {
            focus(selectedTab, event);
            return;
          }
        }
      }
      step(surface, current, event.key === "ArrowDown" ? 1 : -1, event);
    } else {
      const group = current.closest(
        '.dialogActions, .builderSourceModes, .displayTargetList, .settingsButtonRow, .settingsGrid, .settingsToggleGrid, .settingsDisplayChoices, .shortcutCaptureControl, .folderPickerRow',
      );
      if (group) step(group, current, event.key === "ArrowRight" ? 1 : -1, event);
    }
    return;
  }

  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  const toolbar = document.querySelector<HTMLElement>('.topBar');
  const main = document.querySelector<HTMLElement>('.dashboardViewport, .mainScrollArea');
  if (!sidebar || !toolbar || !main) return;
  if (current === document.body) {
    focus(available(sidebar)[0], event);
    return;
  }
  // Only the records view still renders the timer inside the sidebar.
  // The main timer follows the same vertical order as the other card actions.
  if (sidebar.contains(current)) {
    const row = current.closest(".cardTools, .timerControls");
    if (row && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      if (step(row, current, event.key === "ArrowRight" ? 1 : -1, event)) return;
    }
    if (event.key === "ArrowRight") focus(available(main)[0], event);
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      if (step(sidebar, current, event.key === "ArrowDown" ? 1 : -1, event)) return;
      if (event.key === "ArrowUp") focus(available(toolbar)[0], event);
      else focus(main.querySelector<HTMLButtonElement>(".timerDock .timerControls button:enabled") ?? undefined, event);
    }
    return;
  }
  if (toolbar.contains(current)) {
    if (event.key === "ArrowDown") focus(available(main)[0], event);
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const moved = step(toolbar, current, event.key === "ArrowRight" ? 1 : -1, event);
      if (!moved && event.key === "ArrowLeft") focus(available(sidebar)[0], event);
    }
    return;
  }
  if (!main.contains(current)) return;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const recordsTabs = current.closest(".recordsTabs");
    if (recordsTabs) {
      const tabs = available(recordsTabs);
      const next = tabs[tabs.indexOf(current) + (event.key === "ArrowRight" ? 1 : -1)];
      if (next && focus(next, event)) {
        next.click();
        return;
      }
    }
    const group = current.closest(
      ".recordsView .segmentRow, .cardTools, .timerControls, .doNowActions, .emptyHomeActions, .firstRunExamples, " +
      ".firstRunStartActions, .firstRunImportActions, .sceneChoices, .timeChoices, .sceneryControls, " +
      ".disclosureHeaderActions, .nextStepCardControls, .nextStepRowMeta, .todayGrid, .dialogActions, .todayPickerRow",
    );
    const left = event.key === "ArrowLeft";
    if (group && step(group, current, left ? -1 : 1, event)) return;
    if (left) focus(available(sidebar)[0], event);
  } else {
    const moved = step(main, current, event.key === "ArrowDown" ? 1 : -1, event);
    if (!moved && event.key === "ArrowUp") focus(available(toolbar)[0], event);
  }
}
