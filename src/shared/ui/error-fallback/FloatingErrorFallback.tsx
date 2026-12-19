import { useState } from "react";
import { createPortal } from "react-dom";
import {
  ErrorFallbackAction,
  ErrorFallbackBody,
  type ErrorFallbackBodyProps,
} from "@/shared/ui/error-fallback/ErrorFallbackBody";
import "@/shared/ui/error-fallback/FloatingErrorFallback.scss";

/**
 * 浮かせた箱を積むコンテナの id。`index.html` が `#modal-root` の後ろに置いている。
 *
 * コンテナが縦に積むので、同時に何枚出ても重ならない。
 * コンテナを先に用意しておくのは、落ちた後に DOM を作らずに済ませるため。
 */
const OVERLAY_ROOT_ID = "error-overlay-root";

/**
 * 平常時に流れの中の箱を作らない部品を包む境界の `fallback`。
 *
 * `UpdaterScreen` は `createPortal` で出し、モーダルの層は閉じている間 `null` を返す。
 * この2つを流れの中の箱で置き換えると、親の grid の行や flex の列を1つ食って周りの部品が押し出される。
 *
 * 閉じる手段を自分で持つ。`RETRY_LABEL` の出口が効かない失敗では、無いとセッションの間ほかの部品を覆い続ける。
 * **閉じても子は戻らない。** 子を描き直すのは `AppErrorBoundary` の `reset` だけで、ここの `null` は箱を描かないだけ。
 */
export function FloatingErrorFallback({ extraActions, ...body }: ErrorFallbackBodyProps) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  // コンテナが無ければ `body` へ落とす。**積む順は失うが、出ないよりはよい** ——
  // この箱が出る場面では、それが利用者に残る唯一の説明になる
  const root = document.getElementById(OVERLAY_ROOT_ID) ?? document.body;

  return createPortal(
    <div className="error-overlay__item">
      <ErrorFallbackBody
        {...body}
        extraActions={
          <>
            {extraActions}
            <ErrorFallbackAction secondary onClick={() => setDismissed(true)}>
              閉じる
            </ErrorFallbackAction>
          </>
        }
      />
    </div>,
    root,
  );
}
