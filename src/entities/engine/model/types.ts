import type {
  BookChoice,
  EngineInfo,
  StartWarning,
  UnresponsiveReason,
} from "@/entities/engine/api/rust-types";
import type { EngineStartFailure } from "@/entities/engine/lib/engineFailure";

export type EnginePhase = EnginePhaseState["phase"];

/**
 * 検討のエンジンの状態。`exited` は、アプリが終了させていないのに、エンジンのプロセスが終了した
 * 状態である。`unresponsive` は、エンジンのプロセスが応答しない状態である。どちらの状態でも、
 * 設定が同じ間は、アプリは自動では起動し直さない
 */
export type EnginePhaseState =
  | { phase: "idle" }
  | { phase: "initializing" }
  | { phase: "ready" }
  | { phase: "error"; error: EngineStartFailure }
  | { phase: "exited"; lastOutput: string | null }
  | { phase: "unresponsive"; unresponsiveReason: UnresponsiveReason; lastOutput: string | null };

/** 検討のエンジンの起動の設定 */
export type EngineRuntimeConfig = {
  enginePath: string;
  /** 評価関数の絶対パス。選択していない場合は `null` */
  evalPath: string | null;
  /** 使用する定跡。選択していない場合は `null` */
  book: BookChoice | null;
  /** 利用者が指定したオプションの値。キーは USI のオプションの名前である */
  values: Record<string, string>;
};

export type EngineState = EnginePhaseState & {
  engineInfo: EngineInfo | null;
  activeRuntime: EngineRuntimeConfig | null;
  /** 最後に成功した起動で送らなかった設定、または変更して送った設定 */
  startWarnings: StartWarning[];
};

export type EngineAction =
  | { type: "initialize_start" }
  | {
      type: "initialize_success";
      payload: {
        engineInfo: EngineInfo;
        activeRuntime: EngineRuntimeConfig;
        warnings: StartWarning[];
      };
    }
  | { type: "initialize_error"; payload: EngineStartFailure }
  | { type: "engine_exited"; payload: string | null }
  | {
      type: "engine_unresponsive";
      payload: { reason: UnresponsiveReason; lastOutput: string | null };
    }
  | { type: "engine_answered" }
  | { type: "shutdown" };

/**
 * エンジンを使用できない理由。
 *
 * - `no-engine`: エンジンを選択していない
 * - `starting`: 起動の途中。起動し直している間を含む
 * - `failed`: 起動の失敗、エンジンの終了、応答なし、エンジンがないプリセットの選択
 * - `cancelled`: 利用者が起動を中止した
 */
export type EngineNotReadyReason = "no-engine" | "starting" | "failed" | "cancelled";

/** エンジンを使用できるかどうか。使用できない場合は、`notReadyReason` に必ず理由がある */
export type EngineReadiness =
  | { isReady: true; notReadyReason: null }
  | { isReady: false; notReadyReason: EngineNotReadyReason };

export type EngineContextType = EngineReadiness & {
  state: EngineState;

  /**
   * 選択している設定でエンジンを起動する。起動に失敗した場合も reject しないで、`state` に失敗を
   * 設定する。設定がない場合は何も実行しない
   */
  initialize: () => Promise<void>;
  /**
   * 進行中の起動を中止する。`state` は、種類が `cancelled` の失敗になる。同じ設定では、自動で
   * 起動し直さない
   */
  cancelStart: () => void;
  /** 起動の時間が `SLOW_START_MS` を超えた場合は真 */
  slowStart: boolean;
  /** プリセットを選択しているが、プリセットにエンジンがない場合は真 */
  presetIncomplete: boolean;
  /** エンジンに指示が届かなかったことを報告する。起動済みの場合は、`state` を応答なしにする */
  reportUnreachable: () => void;
};
