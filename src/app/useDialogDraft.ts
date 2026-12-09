import { useState, type Dispatch, type SetStateAction } from "react";

/**
 * V170 A2: the editable copy of a dialog's draft, kept inside the dialog.
 *
 * App keeps only the value the dialog was opened with (`opened`); that value is also the "is it
 * open" flag (see the A rules in backlog/v1.7.0/V170-PLAN.md). Typing changes the copy here, so App
 * does not re-render on every key. When App opens the dialog again with a new value, the copy is
 * replaced by it, as App's setter used to do.
 */
export function useDialogDraft<T>(opened: T): [T, Dispatch<SetStateAction<T>>] {
  const [draft, setDraft] = useState(opened);
  const [openedWith, setOpenedWith] = useState(opened);
  if (openedWith !== opened) {
    setOpenedWith(opened);
    setDraft(opened);
    return [opened, setDraft];
  }
  return [draft, setDraft];
}
