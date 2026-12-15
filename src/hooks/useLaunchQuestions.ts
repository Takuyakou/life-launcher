import { useCallback, useEffect, useState } from "react";
import type { ConfirmDialogRequest } from "../components/ConfirmDialog";

// Wait until the previous confirmation closes, including unrelated dialogs.
export function useLaunchQuestions(
  blocked: boolean,
  show: (question: ConfirmDialogRequest) => void,
) {
  const [queue, setQueue] = useState<ConfirmDialogRequest[]>([]);
  useEffect(() => {
    if (blocked || !queue[0]) return;
    show(queue[0]);
    setQueue((current) => current.slice(1));
  }, [blocked, queue, show]);
  return useCallback(
    (question: ConfirmDialogRequest) => setQueue((current) => [...current, question]),
    [],
  );
}
