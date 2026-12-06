import { useEffect, useRef, useState } from "react";
import { closeDecision } from "../lib/closeDecision";
import { destroyWindow, onWindowCloseRequested } from "@/shared/api/window/appWindow";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { pendingWork } from "@/shared/lib/pendingWork";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";

const WAIT_FOR_WRITES: NotifyRequest = {
  tier: "warning",
  presentation: "toast",
  title: "ファイルへの書き込みが終わるまで閉じません",
  body: "書き込みが終わってから、もう一度閉じてください。",
  dedupeKey: "close-guard:writing",
};

const CLOSE_FAILED: NotifyRequest = {
  tier: "warning",
  presentation: "toast",
  title: "ウィンドウを閉じられませんでした",
  body: "もう一度閉じてください。",
  dedupeKey: "close-guard:destroy-failed",
};

/** 出している確認。途中で閉じてよいかと、捨ててよいかの2つ */
type Asking =
  { kind: "whileWriting"; unsavedInputs: string[] } | { kind: "discard"; unsavedInputs: string[] };

function confirmText(asking: Asking): { title: string; subtitle: string } {
  const lost =
    asking.unsavedInputs.length > 0 ? `${asking.unsavedInputs.join("、")}も失われます。` : "";
  if (asking.kind === "whileWriting")
    return {
      title: "ファイルへの書き込みが終わっていません。",
      subtitle: `閉じると、書き込みが途中で終わることがあります。${lost}`,
    };
  return {
    title: `${asking.unsavedInputs.join("、")}は保存されていません。`,
    subtitle: "閉じると失われます。",
  };
}

/**
 * ウィンドウを閉じる要求（× ・終了・OS の閉じる操作・macOS の ⌘Q）を1か所で受け、書き込み中と保存していない入力を守る。
 * **ルートの境界の外に1つだけ置く。** 起動の画面でも、作業画面が描けない間も受ける
 */
export function CloseGuard() {
  const { notify } = useNotify();
  const [asking, setAsking] = useState<Asking | null>(null);
  const askingRef = useRef(false);
  /** 待つよう伝えた時に走っていた書き込みの、最後の番号 */
  const toldToWaitUpToRef = useRef(0);
  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  });

  useEffect(() => {
    const ask = (next: Asking) => {
      askingRef.current = true;
      setAsking(next);
    };
    const unlisten = onWindowCloseRequested(() => {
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
          toldToWaitUpToRef.current = Math.max(...work.writes);
          notifyRef.current(WAIT_FOR_WRITES);
          return true;
        case "confirmCloseWhileWriting":
          ask({ kind: "whileWriting", unsavedInputs: decision.unsavedInputs });
          return true;
        case "confirmDiscard":
          ask({ kind: "discard", unsavedInputs: decision.unsavedInputs });
          return true;
      }
    }).catch((error: unknown) => {
      console.error("[CloseGuard] 閉じる要求を受けられない:", error);
      return () => {};
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);

  if (asking == null) return null;

  const stopAsking = () => {
    askingRef.current = false;
    setAsking(null);
  };

  const closeAnyway = () => {
    stopAsking();
    // 捨ててよいかを聞いている間に書き込みが始まっていたら、それを待つ
    const { writes } = pendingWork();
    if (asking.kind === "discard" && writes.length > 0) {
      toldToWaitUpToRef.current = Math.max(...writes);
      notifyRef.current(WAIT_FOR_WRITES);
      return;
    }
    destroyWindow().catch((error: unknown) => {
      console.error("[CloseGuard] ウィンドウを閉じられない:", error);
      notifyRef.current(CLOSE_FAILED);
    });
  };

  const { title, subtitle } = confirmText(asking);
  return (
    <ConfirmDialog
      title={title}
      subtitle={subtitle}
      confirmLabel="閉じる"
      cancelLabel="閉じない"
      onConfirm={closeAnyway}
      onCancel={stopAsking}
    />
  );
}
