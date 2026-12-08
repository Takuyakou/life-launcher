// v1.6.6: the right-click menu of the WebView (戻る・最新の情報に更新・印刷 ...) is not shown where the
// app has no menu of its own. 「最新の情報に更新」 reloads the whole screen and can drop what is being
// typed. Three cases keep that menu, because it is useful there:
//   - the app already handled the right-click (its own menu called preventDefault): left as it is
//   - a place to type (text box, text area, contenteditable): cut / copy / paste
//   - selected text: copy
// The listener sits on window in the bubbling phase, so every React onContextMenu (root and
// portals) has already run and decided before it.

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function isTypingPlace(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const editable = target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
  if (!editable) return false;
  if (editable instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has(editable.type.toLowerCase());
  }
  return true;
}

function hasSelectedText(view: Window): boolean {
  const selection = view.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim() !== "");
}

export function keepsNativeContextMenu(event: MouseEvent, view: Window = window): boolean {
  return isTypingPlace(event.target) || hasSelectedText(view);
}

export function installNativeContextMenuGuard(target: Window = window): () => void {
  const guard = (event: MouseEvent) => {
    if (event.defaultPrevented) return;
    if (keepsNativeContextMenu(event, target)) return;
    event.preventDefault();
  };
  target.addEventListener("contextmenu", guard);
  return () => target.removeEventListener("contextmenu", guard);
}

// The same rule Tauri's drag script uses (tauri 2.11 window/scripts/drag.js `isDragRegion`), so the
// top bar's window menu opens exactly where a press would move the window: on a
// data-tauri-drag-region element itself (bare value), anywhere under "deep", and never through a
// clickable element that has no drag-region attribute of its own.
const CLICKABLE_TAGS = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "LABEL", "SUMMARY"]);
const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "menuitem",
  "tab",
  "checkbox",
  "radio",
  "switch",
  "option",
]);

function isClickableElement(element: HTMLElement): boolean {
  const role = element.getAttribute("role");
  return (
    CLICKABLE_TAGS.has(element.tagName) ||
    (element.hasAttribute("contenteditable") &&
      element.getAttribute("contenteditable") !== "false") ||
    (element.hasAttribute("tabindex") && element.getAttribute("tabindex") !== "-1") ||
    (role !== null && INTERACTIVE_ROLES.has(role))
  );
}

export function isWindowDragRegionPath(path: readonly EventTarget[]): boolean {
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue;
    const attribute = node.getAttribute("data-tauri-drag-region");
    if (isClickableElement(node) && attribute === null) return false;
    if (attribute === null) continue;
    if (attribute === "false") return false;
    if (attribute === "deep") return true;
    if (attribute === "" || attribute === "true") return node === path[0];
  }
  return false;
}
