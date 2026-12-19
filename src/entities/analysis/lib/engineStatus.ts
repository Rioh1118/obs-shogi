import type { EngineNotReadyReason, EnginePhase, EngineStartFailureKind } from "@/entities/engine";
import type { AnalysisState } from "@/entities/analysis/model/types";

/**
 * 操作列が1語で言うエンジンの状態
 *
 * 判定と遷移の出典は `docs/state-transitions/engine-standardization.md`（記号 V0〜V8 はそちら）。
 */
export type EngineStatus =
  /** V0 `エンジンなし` */
  | "no-engine"
  /** V1 `起動中…` */
  | "starting"
  /** V2 `待機中` */
  | "standing-by"
  /** V3 `検討中`。V4（止め待ち）も語は同じ */
  | "analyzing"
  /** V5 `検討完了` */
  | "finished"
  /** V6 `応答なし` */
  | "unresponsive"
  /** V7 `エンジン終了` */
  | "exited"
  /** V8 `起動失敗` */
  | "failed"
  /** V8 `起動を中止しました` */
  | "cancelled";

type Inputs = {
  phase: EnginePhase;
  /** `isReady` なら `null` */
  notReadyReason: EngineNotReadyReason | null;
  /** 起動の失敗の種類。`phase === "error"` のときだけ非 null */
  failureKind: EngineStartFailureKind | null;
  analysis: Pick<AnalysisState, "isAnalyzing" | "starting" | "finished" | "analyzedSfen">;
  /** 盤の局面 */
  currentSfen: string | null;
};

/**
 * 操作列に出す語を決める。
 *
 * エンジンの状態を先に見る。検討の意思はエンジンが動いていなくても下りないので、先に見ると
 * 動いていないエンジンに `検討中` が出る。
 *
 * 完了は局面まで見る。局面を動かしてから次の探索が始まるまでの間に `検討完了` と言うと、
 * 動かした局面を読み終えたように見える。
 */
export function engineStatusOf({
  phase,
  notReadyReason,
  failureKind,
  analysis,
  currentSfen,
}: Inputs): EngineStatus {
  // 選択が外れたら、前のエンジンが落ちきる前でも `エンジンなし`
  if (notReadyReason === "no-engine") return "no-engine";
  if (phase === "exited") return "exited";
  if (phase === "unresponsive") return "unresponsive";
  if (phase === "error") return failureKind === "cancelled" ? "cancelled" : "failed";
  if (notReadyReason === "starting") return "starting";
  // 選んだプリセットが未設定（起動を試みていないので `phase` は動かない）
  if (notReadyReason === "failed") return "failed";
  if (!analysis.isAnalyzing && !analysis.starting) return "standing-by";
  if (analysis.finished && analysis.analyzedSfen === currentSfen) return "finished";
  return "analyzing";
}
