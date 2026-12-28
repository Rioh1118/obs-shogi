import { toOptionValues } from "@/entities/engine/lib/optionValues";
import type { EngineRuntimeConfig } from "@/entities/engine/model/types";
import type { StartOutcome } from "@/entities/engine/api/rust-types";
import {
  shutdownEngine,
  startAnalysisEngine,
  type EngineRequest,
} from "@/entities/engine/api/tauri";

/**
 * 検討のエンジンを起動または停止する。進行中の起動の完了を待たない。`request` には、呼び出すたびに
 * `nextRequestNumber` の新しい値を渡す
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
