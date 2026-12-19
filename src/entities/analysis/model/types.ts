import type { AnalysisCandidate, AnalysisResult } from "@/entities/engine";
import type { CandidateCache } from "@/entities/analysis/lib/candidateCache";

export type AnalysisState = {
  /**
   * 検討の意思。エンジンが動いているかではない。再起動を跨いで残り、戻ったら読み直す。
   * 立つ条件と下りる条件は `docs/state-transitions/engine-standardization.md`
   */
  isAnalyzing: boolean;
  /** いま解析している局面。開始を頼んだ時点の盤で、盤の現在位置とは限らない */
  analyzedSfen: string | null;
  /**
   * `analyzedSfen` を読んでいるエンジンの起動の設定（`runtimeKeyOf`）。セッションが返った時点で動いていたもの。
   * `analyzedSfen` と同時に書き、同時に空ける
   */
  analyzedEngineKey: string | null;
  /**
   * `analyzedSfen` の探索をエンジンが自分で終えた。`isAnalyzing` は倒さず、局面が動けば読み始める
   * （`engine-standardization.md` の V5）
   */
  finished: boolean;
  /** ■ を押してから、エンジンが止まるまで。この間 ■ は押せない（V4） */
  stopping: boolean;
  /**
   * ▶ を押してからセッションが返るまで。語はこの間も `検討中`（V3）。
   * `isAnalyzing` を立てると局面の追従が動いて ▶ と同じ開始を2本頼むので、別に持つ
   */
  starting: boolean;
  candidates: AnalysisCandidate[];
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

/** 候補手を除いた検討の状態。候補手は 80ms ごとに変わるので、それを読まない部品はこちらを読む */
type AnalysisStatus = Omit<AnalysisState, "candidates">;

/**
 * 候補手を読まない部品が使うインターフェース（`useAnalysisStatus`）。候補手が変わっても値は変わらない
 */
export type AnalysisStatusContextType = {
  state: AnalysisStatus;
  startAnalysis: AnalysisContextType["startAnalysis"];
  stopAnalysis: AnalysisContextType["stopAnalysis"];
};

/**
 * 解析ペインが使うインターフェース
 *
 * 載せるのはスライスの外に呼び出し側が居るものだけ（`index.ts`）。
 *
 * `clear_results` が届くのは `state` の中だけで、`candidateCache` には届かない。
 * キャッシュは件数の上限で古い鍵から捨てる（`lib/candidateCache.ts`）。
 */
export type AnalysisContextType = {
  state: AnalysisState;

  /**
   * 停止中に出す候補手のキャッシュ。持ち主と寿命は `lib/candidateCache.ts`。
   *
   * `state` には載せない。キャッシュは表示を駆動する値ではなく、結果を捨てても停止中に見えていた
   * 候補手は見えたままでよいので、`clear_results` の対象にしない。
   */
  candidateCache: CandidateCache;

  /**
   * ▶ の操作。盤の局面で開始を頼む。エンジンが無いと断られたときは断りを立てず、検討の意思を立てて
   * resolve する（起動が通れば同じ局面で始め直す）。
   *
   * 断るときは `state.error` に載せてから reject し、帯（`AnalysisRefusalBridge`）が文を出す
   * （分岐と文言は `docs/state-transitions/analysis.md` の ※15）。読む局面が無いときだけは断りを立てずに
   * reject する。▶ が `disabled` なので出す先が無い。
   *
   * アンマウント、停止、読む局面の消失で要らなくなった要求は、静かに resolve する。
   */
  startAnalysis: () => Promise<void>;
  /**
   * ■ の操作。検討は必ず切れる。停止が Rust に届かなければ、エンジンを `応答なし` にして
   * reject する（`analysis.md` の ※7、F-7）。復帰は再起動
   */
  stopAnalysis: () => Promise<void>;
};
