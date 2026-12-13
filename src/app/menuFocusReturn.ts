// V170 F2: where the focus goes back to after a dialog that was opened from a context-menu item.
//
// A dialog takes "the focused control" as the place to return to when it opens. A menu item that
// opens a dialog is focused at that moment, and it leaves the DOM with the menu, so the focus used
// to fall to <body>. The menu now hands the focus back to its opener before the item runs (see
// ContextMenu), so the dialog takes the opener. The opener can still disappear while the dialog is
// open (the Project it belongs to was deleted); for that case the menu remembers, per opener, the
// same kind of control by its classes and place, and the add button of its section.

type Fallback = { selector: string; index: number; addButton: HTMLElement | null };

const fallbacks = new WeakMap<HTMLElement, Fallback>();

/**
 * The opener a menu item has just handed over. A dialog whose field has autoFocus already holds the
 * focus when its effects run, so it asks for this instead of reading the focused control. It is
 * only good for the item's own click (the dialog's effects run in that same task): the next frame
 * drops it.
 */
let handedOpener: HTMLElement | null = null;

function sameKindSelector(element: HTMLElement): string {
  const classes = Array.from(element.classList).map((name) => `.${CSS.escape(name)}`);
  return `${element.tagName.toLowerCase()}${classes.join("")}`;
}

/** Called when a menu item is picked: remembers how to find a replacement for `opener`. */
export function rememberMenuOpener(opener: HTMLElement) {
  const selector = sameKindSelector(opener);
  fallbacks.set(opener, {
    selector,
    index: Array.from(document.querySelectorAll<HTMLElement>(selector)).indexOf(opener),
    addButton: opener.closest("section")?.querySelector<HTMLElement>(".sectionAddButton") ??
      opener.closest(".dashboardList")?.querySelector<HTMLElement>(".listToolbar .sectionAddButton") ?? null,
  });
  handedOpener = opener;
  window.requestAnimationFrame(() => {
    if (handedOpener === opener) handedOpener = null;
  });
}

/** Where a dialog opening now returns the focus to: a handed-over menu opener, else the focus. */
export function dialogOpener(): HTMLElement | null {
  const handed = handedOpener;
  handedOpener = null;
  if (handed?.isConnected) return handed;
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

/**
 * The control to give the focus back to: `target` itself while it is in the document; when it is
 * gone, the same kind of control at the same place, then the one before it, then the section's add
 * button. Null when there is nothing to go back to.
 */
export function focusReturnTarget(target: HTMLElement | null): HTMLElement | null {
  if (!target) return null;
  if (target.isConnected) return target;
  const fallback = fallbacks.get(target);
  if (!fallback || fallback.index < 0) return null;
  const sameKind = Array.from(document.querySelectorAll<HTMLElement>(fallback.selector));
  return (
    sameKind[fallback.index] ??
    sameKind[fallback.index - 1] ??
    (fallback.addButton?.isConnected ? fallback.addButton : null)
  );
}
