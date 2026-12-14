import initWasm from "oxshogi";

/**
 * oxshogi の WASM を読み込む。棋譜と局面の関数は、これが済むまで呼べない。
 *
 * 起動の入口（`src/main.tsx`）が画面を描く前に1回だけ待つ。テストは `src/__tests__/setupOxshogi.ts` が
 * 同期で読み込む。
 */
export async function loadOxshogi(): Promise<void> {
  await initWasm();
}
