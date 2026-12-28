import type { AnalysisCandidate, AnalysisResult } from "@/entities/engine";
import type { CandidateCache } from "@/entities/analysis/lib/candidateCache";

export type AnalysisState = {
  /**
   * 検討を開始する指示があるかどうか。エンジンが探索していることは示さない。エンジンの再起動の間も
   * 真のままである
   */
  isAnalyzing: boolean;
  /** 検討を依頼した局面。盤に表示している局面と異なる場合がある */
  analyzedSfen: string | null;
  /** `analyzedSfen` を検討しているエンジンの、起動の設定のキー（`runtimeKeyOf` の値） */
  analyzedEngineKey: string | null;
  /**
   * エンジンが `analyzedSfen` の探索を自分で完了したかどうか。真の場合も `isAnalyzing` は
   * 真のままである
   */
  finished: boolean;
  /** 中断の応答を待っているかどうか */
  stopping: boolean;
  /**
   * 利用者が検討を開始してから、応答が返るまでの間かどうか。局面の移動による開始では真にならない
   */
  starting: boolean;
  candidates: AnalysisCandidate[];
  /** 画面に表示する、検討の拒否の文 */
  error: string | null;
};

export type AnalysisAction =
  | { type: "start_analysis"; payload: { sfen: string; engineKey: string | null } }
  | { type: "hold_intent" }
  | { type: "begin_start" }
  | { type: "end_start" }
  | { type: "begin_stop" }
  | { type: "engine_restored" }
  | { type: "stop_analysis" }
  | { type: "finish_analysis"; payload: AnalysisResult }
  | { type: "update_result"; payload: AnalysisResult }
  | { type: "set_error"; payload: string }
  | { type: "clear_results" };

type AnalysisStatus = Omit<AnalysisState, "candidates">;

/**
 * `AnalysisContextType` のうち、候補手を除いた値。候補手だけが変わった場合は、値の参照が変わらない
 */
export type AnalysisStatusContextType = {
  state: AnalysisStatus;
  startAnalysis: AnalysisContextType["startAnalysis"];
  stopAnalysis: AnalysisContextType["stopAnalysis"];
};

export type AnalysisContextType = {
  state: AnalysisState;

  candidateCache: CandidateCache;

  /**
   * 盤の局面の検討を開始する。実行中の開始がある場合は、新しく開始しないで、その開始の Promise を
   * 返す。
   *
   * Rust が拒否した場合と、イベントをリッスンできていない場合は、`state.error` に文を設定してから
   * reject する。盤の局面がない場合は、`state.error` を設定しないで reject する。エンジンが
   * 起動していない場合と、エンジンに書き込めない場合は resolve して、エンジンが復帰した時点で
   * 開始する。応答を待つ間に中断された開始も resolve する。
   */
  startAnalysis: () => Promise<void>;
  /**
   * 検討を中断する。`isAnalyzing` は、停止が失敗した場合も偽になる。停止が失敗した場合は、
   * エンジンの状態を `unresponsive` にして reject する。
   */
  stopAnalysis: () => Promise<void>;
};
