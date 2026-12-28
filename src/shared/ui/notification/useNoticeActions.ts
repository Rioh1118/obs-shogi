import { useState } from "react";
import type { NotifyAction } from "@/shared/lib/notification/types";

export function useNoticeActions(actions: readonly NotifyAction[]) {
  const [running, setRunning] = useState<NotifyAction | null>(null);
  const [failed, setFailed] = useState<NotifyAction | null>(null);

  const invoke = (action: NotifyAction) => {
    if (running !== null) return;
    setFailed(null);
    setRunning(action);
    void Promise.resolve()
      .then(() => action.run())
      .catch((cause: unknown) => {
        console.error(`[notification] 「${action.label}」が失敗した`, cause);
        setFailed(action);
      })
      .finally(() => {
        setRunning((current) => (current === action ? null : current));
      });
  };

  return {
    running,
    failed: failed && actions.includes(failed) ? failed : null,
    invoke,
  };
}
