import { getCurrentWindow } from "@tauri-apps/api/window";
import { useState } from "react";
import { X } from "lucide-react";
import {
  ErrorFallbackAction,
  ErrorFallbackBody,
  type ErrorFallbackBodyProps,
} from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { windowControlsKind } from "@/shared/ui/windowControls";
import { QUIT_FROM_OS } from "@/shared/lib/quitFromOs";
import "@/app/RootErrorFallback.scss";

type Props = Omit<ErrorFallbackBodyProps, "extraActions" | "afterAction">;

export function RootErrorFallback(view: Props) {
  const [closeFailed, setCloseFailed] = useState(false);

  const close = async () => {
    try {
      await getCurrentWindow().close();
    } catch (cause) {
      console.error("[RootErrorFallback] ウィンドウを閉じられない:", cause);
      setCloseFailed(true);
    }
  };

  return (
    <div className="root-error-fallback">
      <div
        className={`root-error-fallback__chrome root-error-fallback__chrome--${windowControlsKind()}`}
        data-tauri-drag-region
      >
        <button
          type="button"
          className="root-error-fallback__close"
          onClick={close}
          aria-label="ウィンドウを閉じる"
          data-tauri-drag-region="false"
        >
          <X aria-hidden="true" />
        </button>
      </div>

      <div className="root-error-fallback__body">
        <ErrorFallbackBody
          {...view}
          extraActions={
            <ErrorFallbackAction onClick={close} secondary>
              ウィンドウを閉じる
            </ErrorFallbackAction>
          }
          afterAction={
            closeFailed && (
              <p className="root-error-fallback__closeError" role="alert">
                ウィンドウを閉じられませんでした。{QUIT_FROM_OS}
              </p>
            )
          }
        />
      </div>
    </div>
  );
}
