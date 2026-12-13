import { getCurrentWindow } from "@tauri-apps/api/window";
import { useState } from "react";
import { X } from "lucide-react";
import {
  ErrorFallbackAction,
  ErrorFallbackBody,
  type ErrorFallbackBodyProps,
} from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { windowControlsKind } from "@/shared/ui/windowControls";
import "./RootErrorFallback.scss";

/** 本文に渡す値。押した結果の知らせ（`afterAction`）はこの画面が自分で埋める */
type Props = Omit<ErrorFallbackBodyProps, "extraActions" | "afterAction">;

/**
 * root の境界が最後に出す画面。ウィンドウを動かす帯と閉じるボタンを自分で持つ。
 *
 * ウィンドウ枠は自前で描いている（`src-tauri/tauri.conf.json` の `decorations: false`）。
 * `getCurrentWindow()` はレンダで呼ばず、押されたときだけ呼ぶ。Tauri の API が使えなくても
 * 帯（`data-tauri-drag-region`）は生き、ウィンドウを動かすことはできる。
 */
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
                ウィンドウを閉じられませんでした。OS の終了操作（macOS は ⌘Q、Windows と Linux は
                Alt+F4）でアプリを終了してください。
              </p>
            )
          }
        />
      </div>
    </div>
  );
}
