import type { Root } from "react-dom/client";
import App from "@/app/App";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { RootErrorFallback } from "@/app/RootErrorFallback";
import "@/app/styles/global.scss";
import "@/app/App.scss";

/**
 * 棋譜の読み手（oxshogi の WASM）を読み込んでから画面を描く。
 *
 * 読み込めなければ白い画面のままにせず、理由を出す。棋譜を開く・指す・保存するどれも
 * 読み手を通るので、読めないまま画面を出すと最初の操作で落ちる。
 */
export async function startApp(root: Root, loadWasm: () => Promise<void>): Promise<void> {
  try {
    await loadWasm();
  } catch (error) {
    console.error("[startApp] 棋譜の読み手を読み込めない:", error);
    root.render(
      <div className="app-root">
        <RootErrorFallback
          label="画面"
          error={error}
          reset={() => window.location.reload()}
          hint={`棋譜の読み手（WebAssembly）を読み込めませんでした。「${RETRY_LABEL}」で読み込み直します。直らない場合は、表示された内容を添えて報告してください。`}
        />
      </div>,
    );
    return;
  }
  root.render(<App />);
}
