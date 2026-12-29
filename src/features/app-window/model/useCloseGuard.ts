import { useEffect, useEffectEvent, useRef, useState } from "react";
import { closeDecision, type CloseConfirmation } from "@/features/app-window/lib/closeDecision";
import { destroyWindow, onWindowCloseRequested } from "@/shared/api/window/appWindow";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { pendingWork } from "@/shared/lib/pendingWork";
import { CLOSE_FAILED_NOTICE } from "@/shared/lib/useWindowActions";

const WAIT_FOR_WRITES: NotifyRequest = {
  tier: "warning",
  presentation: "toast",
  title: "ファイルへの書き込みが終わるまで閉じません",
  body: "書き込みが終わってから、もう一度閉じてください。",
  dedupeKey: "close-guard:writing",
};

/**
 * ウィンドウを閉じる要求を受信して、書き込みの途中または保存していない入力がある場合に、閉じる処理を中断する。
 *
 * 戻り値の `confirmation` は、利用者に確認している内容である。確認していない場合は `null` である。
 */
export function useCloseGuard() {
  const { notify } = useNotify();
  const [confirmation, setConfirmation] = useState<CloseConfirmation | null>(null);
  // 次の閉じる要求は、`confirmation` を反映する再レンダリングの前に届く場合がある。
  const askingRef = useRef(false);
  const toldToWaitUpToRef = useRef(0);

  const tellToWait = (writes: number[]) => {
    toldToWaitUpToRef.current = Math.max(...writes);
    notify(WAIT_FOR_WRITES);
  };

  const ask = (next: CloseConfirmation) => {
    askingRef.current = true;
    setConfirmation(next);
  };

  const cancel = () => {
    askingRef.current = false;
    setConfirmation(null);
  };

  const closeAnyway = () => {
    cancel();
    const { writes } = pendingWork();
    if (confirmation?.kind === "confirmDiscard" && writes.length > 0) {
      tellToWait(writes);
      return;
    }
    destroyWindow().catch((error: unknown) => {
      console.error("[CloseGuard] ウィンドウを閉じられない:", error);
      notify(CLOSE_FAILED_NOTICE);
    });
  };

  const keepOpen = useEffectEvent((): boolean => {
    const work = pendingWork();
    const decision = closeDecision(work, {
      asking: askingRef.current,
      toldToWaitUpTo: toldToWaitUpToRef.current,
    });
    switch (decision.kind) {
      case "close":
        return false;
      case "alreadyAsking":
        return true;
      case "waitForWrites":
        tellToWait(work.writes);
        return true;
      case "confirmCloseWhileWriting":
      case "confirmDiscard":
        ask(decision);
        return true;
    }
  });

  useEffect(() => {
    const unlisten = onWindowCloseRequested(() => keepOpen()).catch((error: unknown) => {
      console.error("[CloseGuard] 閉じる要求を受けられない:", error);
      return () => {};
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  return { confirmation, closeAnyway, cancel };
}
