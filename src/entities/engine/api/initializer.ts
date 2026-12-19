import { toOptionValues } from "@/entities/engine/lib/optionValues";
import type { EngineRuntimeConfig } from "@/entities/engine/model/types";
import type { StartOutcome } from "@/entities/engine/api/rust-types";
import {
  shutdownEngine,
  startAnalysisEngine,
  type EngineRequest,
} from "@/entities/engine/api/tauri";

/**
 * 解析用エンジンの起動と停止。`provider.tsx` がテストで差し替える継ぎ目。
 *
 * **重なった呼び出しをここで束ねない。** 起動中に次の起動や停止が来たときの始末は
 * Rust が持つ（`EngineAnalyzer::start_engine`: 前の起動を落とし、前の呼び出しは
 * `cancelled` で断られる。順序は `request` の番号で決まる）。ここで進行中の起動を使い回すと、
 * 別の設定の起動結果を新しい設定のものとして受け取る。
 * 停止も進行中の起動を待たない。待つと、`readyok` を返さないエンジンで停止ごと固まる
 */
export const engineInitializer = {
  initialize: (runtime: EngineRuntimeConfig, request: EngineRequest): Promise<StartOutcome> =>
    startAnalysisEngine({
      enginePath: runtime.enginePath,
      values: toOptionValues(runtime),
      evalPath: runtime.evalPath,
      book: runtime.book,
      request,
    }),
  shutdown: (request: EngineRequest): Promise<void> => shutdownEngine(request),
};
