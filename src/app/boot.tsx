import type { Root } from "react-dom/client";
import App from "@/app/App";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { RootErrorFallback } from "@/app/RootErrorFallback";
import "@/app/styles/global.scss";
import "@/app/App.scss";

/** `loadWasm` が完了した後に、アプリを表示する。`loadWasm` が失敗した場合は、失敗の画面を表示する。 */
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
