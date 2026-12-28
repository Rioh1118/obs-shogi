import type { AnalysisResult } from "@/entities/engine";

/**
 * Rust が返す、詰み探索の結論。
 *
 * - `mate`: 詰み。`moves` は USI の表記の詰み手順である
 * - `winFound`: 勝ちを読み切った。`plies` はエンジンが返した手数で、`moves` の長さより大きい
 *   場合がある。`moves` は王手の連続とは限らない
 * - `noMate`: 不詰
 * - `timeout`: 上限時間を過ぎた
 * - `cancelled`: 利用者が中止した
 * - `notSupported`: エンジンが詰み探索に対応していない
 * - `unreadable`: エンジンの応答を読み取れない
 * - `engineExited`: 探索中にエンジンのプロセスが終了した
 * - `stopUnanswered`: エンジンが中止に応答しなかった。エンジンのプロセスは終了している
 */
export type MateConclusion =
  | { kind: "mate"; moves: string[] }
  | { kind: "winFound"; plies: number; moves: string[] }
  | { kind: "noMate" }
  | { kind: "timeout" }
  | { kind: "cancelled" }
  | { kind: "notSupported" }
  | { kind: "unreadable" }
  | { kind: "engineExited" }
  | { kind: "stopUnanswered" };

/**
 * 詰み探索を開始できなかった理由。
 *
 * - `analysisUnresponsive`: 検討のエンジンが `stop` に `bestmove` を返していない
 * - `engineFailed`: 詰将棋エンジンを起動できなかった
 * - `superseded`: 開始する前に、別のリクエストが取り消した
 * - `refused`: その他の理由
 */
export type MateStartFailureKind =
  "analysisUnresponsive" | "engineFailed" | "superseded" | "refused";

/** 詰み探索の番号。`startMateSearch` の戻り値と、途中経過と完了のイベントを照合する */
export type MateSessionId = string;

/** 詰み探索の途中経過のイベントの値 */
export type MateSearchUpdate = { sessionId: MateSessionId; result: AnalysisResult };
/** 詰み探索の完了のイベントの値 */
export type MateSearchFinished = MateSearchUpdate & { conclusion: MateConclusion };
