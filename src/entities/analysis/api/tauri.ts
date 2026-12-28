import { invoke } from "@tauri-apps/api/core";

/**
 * 局面の検討を開始して、Rust が作成したセッションの識別子を返す。
 *
 * Rust は、実行中の検討を停止してから探索を開始する。エンジンが起動中の場合は、起動の完了を待つ。
 * Rust が開始を拒否した場合は reject する。拒否の理由は `isAnalysisStartNoEngine` と
 * `isAnalysisStartUnreachable` で判定する。
 */
export async function startAnalysis(sfen: string): Promise<AnalysisSessionId> {
  return (await invoke<string>("start_analysis", { position: sfen })) as AnalysisSessionId;
}

declare const analysisSessionIdBrand: unique symbol;

/** Rust が発行した検討のセッションの識別子 */
export type AnalysisSessionId = string & { readonly [analysisSessionIdBrand]: true };

export type BlockingReleasePoint = "stop";
export type QuietReleasePoint = "no-position";
export type DiscardReleasePoint = "late-start" | "late-restart";
type SweepReleasePoint = "unmount";

/** 停止を依頼した経路の名前。Rust がログに出力する。 */
export type SessionReleasePoint =
  BlockingReleasePoint | QuietReleasePoint | DiscardReleasePoint | SweepReleasePoint;

const refusalFlag = (e: unknown, flag: "unreachable" | "noEngine"): boolean =>
  typeof e === "object" && e !== null && flag in e && (e as Record<string, unknown>)[flag] === true;

/** `startAnalysis` の拒否の理由が、エンジンに書き込めなかったことである場合に真を返す */
export function isAnalysisStartUnreachable(e: unknown): boolean {
  return refusalFlag(e, "unreachable");
}

/** `startAnalysis` の拒否の理由が、検討のエンジンが起動していないことである場合に真を返す */
export function isAnalysisStartNoEngine(e: unknown): boolean {
  return refusalFlag(e, "noEngine");
}

/**
 * 停止の結果。`unanswered` は、セッションを解放したが、エンジンが `stop` に `bestmove` を
 * 返していない状態である。Rust は `bestmove` が返るまで、次の検討の開始を拒否する。
 */
export type StopOutcome = "stopped" | "unanswered";

/**
 * 検討を停止する。
 *
 * `sessionId` が `undefined` の場合は、実行中の検討を全部停止する。`sessionId` のセッションがすでに
 * 存在しない場合は成功する。別のセッションが実行中の場合は、停止しないで reject する。
 */
export async function stopAnalysis(
  sessionId: AnalysisSessionId | undefined,
  by: SessionReleasePoint,
): Promise<StopOutcome> {
  return await invoke<StopOutcome>("stop_analysis", { sessionId, by });
}
