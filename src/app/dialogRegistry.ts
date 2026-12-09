// V170 A0: the main window's dialogs in one table, so "which dialog does Escape close first",
// "is any dismissible dialog open" and "is the skip link hidden" are read from one place.
//
// Nothing here owns state. App still keeps every flag and passes them in as one object; the order
// and the two sets below are the ones App.tsx and useFirstRunAndGuidedActions used before A0.
// tests/unit/dialog-registry.test.ts pins them.

/** Escape (and the shared dismiss path) closes the first open one, in this order. */
export const DISMISS_ORDER = [
  "todayPicker",
  "inboxAdd",
  "inboxEdit",
  "helpGuide",
  "settings",
  "drop",
  "sessionEdit",
  "manualSession",
  "buttonEdit",
  "projectEdit",
  "nextStepEdit",
  "completionFollowup",
  "groupRename",
  "groupDraft",
] as const;

export type DismissibleDialogId = (typeof DISMISS_ORDER)[number];

/** Dialogs that Escape never closes through the shared path; they only hide the skip link. */
export const BLOCKING_DIALOGS = [
  "confirm",
  "softwareResetChoice",
  "softwareResetProgress",
  "earlyStop",
  "importDialog",
  "completionPrompt",
] as const;

export type BlockingDialogId = (typeof BLOCKING_DIALOGS)[number];

export type DialogId = DismissibleDialogId | BlockingDialogId;

export type DialogOpenMap = Readonly<Record<DialogId, boolean>>;

/**
 * While any of these is open the skip link is not rendered. It is not the same set as
 * DISMISS_ORDER: the Today picker, the wishlist add / edit, the Next Step editor and the completion
 * follow-up keep the skip link (as before A0).
 */
export const SKIP_LINK_BLOCKERS: ReadonlySet<DialogId> = new Set<DialogId>([
  "settings",
  "helpGuide",
  "confirm",
  "softwareResetChoice",
  "softwareResetProgress",
  "earlyStop",
  "manualSession",
  "sessionEdit",
  "buttonEdit",
  "projectEdit",
  "drop",
  "importDialog",
  "groupDraft",
  "groupRename",
  "completionPrompt",
]);

export function firstOpenDismissible(open: DialogOpenMap): DismissibleDialogId | null {
  return DISMISS_ORDER.find((id) => open[id]) ?? null;
}

export function hasOpenDismissible(open: DialogOpenMap): boolean {
  return firstOpenDismissible(open) !== null;
}

export function isSkipLinkBlocked(open: DialogOpenMap): boolean {
  for (const id of SKIP_LINK_BLOCKERS) {
    if (open[id]) return true;
  }
  return false;
}
