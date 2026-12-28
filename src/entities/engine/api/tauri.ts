import { invoke } from "@tauri-apps/api/core";
import { nextRequestNumber } from "@/entities/engine/api/requestNumber";
import type {
  BookChoice,
  ProbeOutcome,
  SetOptionValue,
  StartOutcome,
} from "@/entities/engine/api/rust-types";

/** 起動と停止のリクエストの番号。Rust は、受け取り済みの番号より古い番号のリクエストを拒否する */
export type EngineRequest = number;

type StartAnalysisEngineArgs = {
  enginePath: string;
  values: SetOptionValue[];
  evalPath: string | null;
  book: BookChoice | null;
  request: EngineRequest;
};

/**
 * 検討のエンジンを起動して、`readyok` を受け取った後に resolve する。`readyok` を待つ時間に
 * 上限はない。プロセスの起動と、`usiok` を待つ時間には上限がある。
 *
 * 起動できなかった場合は reject する。`asStartFailure` で変換する。新しい番号の起動または停止を
 * 呼び出すと、進行中の起動は、種類が `cancelled` の失敗で reject する。
 */
export async function startAnalysisEngine(args: StartAnalysisEngineArgs): Promise<StartOutcome> {
  return await invoke("start_analysis_engine", args);
}

/**
 * エンジンを一時的に起動して、名前、作者、オプションの定義を読み込む。
 *
 * 次の `probeEngine` を呼び出すと、起動の途中の読み込みは、種類が `cancelled` の失敗で reject
 * する。
 * 完了した読み込みの結果は届くので、`token` が最後の呼び出しの値と異なる結果と失敗は無視する。
 * 失敗の値は `asStartFailure` で変換する。
 */
export function probeEngine(enginePath: string): { token: number; outcome: Promise<ProbeOutcome> } {
  const token = nextRequestNumber();
  return { token, outcome: invoke<ProbeOutcome>("probe_engine", { enginePath, token }) };
}

/**
 * 検討のエンジンと、進行中の起動を停止する。`request` が受け取り済みの番号より古い場合は、何も
 * 実行しない
 */
export async function shutdownEngine(request: EngineRequest): Promise<void> {
  return await invoke("shutdown_engine", { request });
}
