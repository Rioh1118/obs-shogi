import { useState } from "react";
import { createPortal } from "react-dom";
import {
  ErrorFallbackAction,
  ErrorFallbackBody,
  type ErrorFallbackBodyProps,
} from "@/shared/ui/error-fallback/ErrorFallbackBody";
import "@/shared/ui/error-fallback/FloatingErrorFallback.scss";

const OVERLAY_ROOT_ID = "error-overlay-root";

/**
 * 失敗の表示を、`#error-overlay-root` に、画面の要素の前面に表示する。
 *
 * 「閉じる」で表示を消しても、例外が発生したコンポーネントは表示されない。
 */
export function FloatingErrorFallback({ extraActions, ...body }: ErrorFallbackBodyProps) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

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
