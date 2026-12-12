import { invoke } from "@tauri-apps/api/core";

/**
 * 局面を渡して検討を始め、Rust が作ったセッションの識別子を返す。`sfen` は盤の SFEN を手を加えずに渡す。
 *
 * Rust は走っている検討を止めてから局面を送り、`go infinite` を出す。エンジンを起動している途中なら、
 * 起動が終わるのを待ってから読む（`coordinator.rs` の `start_analysis_impl`）。前のセッションを返していなくても断らない。
 *
 * 断るときの値は Rust の `StartRefusal`。`isAnalysisStartNoEngine` と `isAnalysisStartUnreachable` で見分ける
 */
export async function startAnalysis(sfen: string): Promise<AnalysisSessionId> {
  return (await invoke<string>("start_analysis", { position: sfen })) as AnalysisSessionId;
}

declare const analysisSessionIdBrand: unique symbol;

/**
 * Rust が渡した解析のセッションの識別子。素の `string` と取り違えないための brand。
 *
 * `AnalysisProvider`（`entities/analysis/model/provider.tsx`）は同じスコープに SFEN を同じ型で
 * 並べて持つ。取り違えると本物の `info` がセッションの照合に通らず全部落ち、停止は `Err` になる。
 *
 * **鋳造してよいのは IPC の境界だけ**（`startAnalysis` の戻り値と、`api/events` が
 * `listen` の型引数で受ける通知）。`as` と綴りを書けるファイルは
 * `src/__tests__/analysisSessionId.test.ts` が固定している
 */
export type AnalysisSessionId = string & { readonly [analysisSessionIdBrand]: true };

/** 応答を待てる経路。失敗を呼び出し側へ投げる */
export type BlockingReleasePoint = "stop";
/** 応答を待てない経路。落ちても画面に出せない */
export type QuietReleasePoint = "no-position";
/** 要らなくなった開始が持ってきたセッションを捨てる経路 */
export type DiscardReleasePoint = "late-start" | "late-restart";
/**
 * セッションを指さない停止に添える経路。指さない停止は Rust のセッションを全部空けるので、
 * セッションを指す経路と取り違えないよう分けておく
 */
type SweepReleasePoint = "unmount";

/**
 * 停止をどの経路から呼んだか。Rust のログにそのまま出る（理由は `coordinator.rs` の `stop_all_sessions`）。
 *
 * 値の集合が閉じていることがこの引数の価値なので、境界を跨いでも `string` に落とさず、省略もできない。
 * Rust 側は名乗らない呼び出し側のために `unnamed` を持つが、TS からはそこへ落ちない。
 */
export type SessionReleasePoint =
  BlockingReleasePoint | QuietReleasePoint | DiscardReleasePoint | SweepReleasePoint;

const refusalFlag = (e: unknown, flag: "unreachable" | "noEngine"): boolean =>
  typeof e === "object" && e !== null && flag in e && (e as Record<string, unknown>)[flag] === true;

/**
 * 開始の断りが、エンジンへ書けなかったためか。
 *
 * 書けなかったときは `応答なし` に入り、検討の意思が残る。やり直しても同じ断りになる失敗とは次の手が違う
 */
export function isAnalysisStartUnreachable(e: unknown): boolean {
  return refusalFlag(e, "unreachable");
}

/**
 * 開始の断りが、検討のエンジンが無いためか（選んでいない、外した、起動に失敗した、終わった）。
 *
 * 断りの文は出さない。エンジンが無いことはエンジンの語と帯が言い、起動が通れば同じ局面で始め直す
 */
export function isAnalysisStartNoEngine(e: unknown): boolean {
  return refusalFlag(e, "noEngine");
}

/**
 * 停止の結末。`unanswered` はセッションは空いたがエンジンが答えていない状態で、失敗ではない。
 * Rust は答えが来るまで次の開始を断る
 */
export type StopOutcome = "stopped" | "unanswered";

/**
 * 解析を止める。`by` の意味は `SessionReleasePoint` に置く。
 *
 * **`sessionId` を省くと、自分の1本ではなく走っている解析を全部止める**
 * （Rust は `stop_all_sessions` に落ちる）。
 *
 * 指したときは持ち主を照合する。別のセッションが走っているなら `Err` で、止まらないまま解決はしない。
 * 指した相手が既に居ないときだけは `Ok` で返る（要求は「止まっていること」なので満たせている）
 */
export async function stopAnalysis(
  sessionId: AnalysisSessionId | undefined,
  by: SessionReleasePoint,
): Promise<StopOutcome> {
  return await invoke<StopOutcome>("stop_analysis", { sessionId, by });
}
