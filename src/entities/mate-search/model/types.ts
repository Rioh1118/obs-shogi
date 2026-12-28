import type { AnalysisCandidate } from "@/entities/engine";
import type { MateConclusion } from "@/shared/api/wire.gen";
import type { MateSessionId } from "@/entities/mate-search/api/tauri";

/**
 * 画面に表示する、詰み探索の結論。Rust が返す結論に、開始できなかった場合の2つを追加している。
 * `startFailed` はエンジンを起動できなかった場合、`refused` はその他の原因で開始できなかった
 * 場合である。
 */
export type MateOutcome = MateConclusion | { kind: "startFailed" } | { kind: "refused" };

/**
 * 詰み探索の状態。
 *
 * - `closed`: 詰み探索を実行していない
 * - `preparing`: 検討の中断を待っている
 * - `starting`: 詰将棋エンジンの起動を待っている
 * - `searching`: 探索中。`sessionId` は、開始の応答が届くまで `null` である。`startedAt` は
 *   `Date.now()` の値である
 * - `finished`: 結論がある。`elapsedMs` は、探索の番号を受け取る前に完了した場合に `null` になる
 *
 * `stopping` は、中止の応答を待っている間に `true` になる。
 */
export type MateSearchState =
  | { phase: "closed" }
  | { phase: "preparing"; sfen: string }
  | { phase: "starting"; sfen: string; stopping: boolean }
  | {
      phase: "searching";
      sfen: string;
      stopping: boolean;
      sessionId: MateSessionId | null;
      startedAt: number;
      candidates: AnalysisCandidate[];
    }
  | {
      phase: "finished";
      sfen: string;
      elapsedMs: number | null;
      candidates: AnalysisCandidate[];
      outcome: MateOutcome;
    };

export type MateSearchAction =
  | { type: "prepare"; sfen: string }
  | { type: "begin"; sfen: string; warm: boolean; now: number }
  | { type: "accept"; sessionId: MateSessionId; now: number }
  | { type: "update"; sessionId: MateSessionId; candidates: AnalysisCandidate[] }
  | {
      type: "finish";
      sessionId: MateSessionId;
      candidates: AnalysisCandidate[];
      outcome: MateOutcome;
      now: number;
    }
  | { type: "fail"; outcome: MateOutcome }
  | { type: "begin_stop" }
  | { type: "end_stop" }
  | { type: "close" };

/**
 * 詰み探索を開始できるか。`unset` はプリセットの選択がないこと、`incomplete` は選択している
 * プリセットにエンジンの設定がないことを表す。
 */
export type MateSearchAvailability = "ready" | "unset" | "incomplete";

/**
 * 詰み探索の状態と操作。
 *
 * - `ownsTable`: 候補手の表に、検討の結果ではなく詰み探索の結果を表示するか。盤の局面が探索の局面と
 *   異なる場合は `false` になる
 * - `toggle`: 実行中の場合は中止して、それ以外の場合は開始する。失敗は、例外ではなく `state` の
 *   結論で表す
 * - `dismiss`: 探索を中止して、結論を破棄する
 */
export type MateSearchContextType = {
  state: MateSearchState;
  ownsTable: boolean;
  availability: MateSearchAvailability;
  toggle: () => Promise<void>;
  dismiss: () => void;
};
