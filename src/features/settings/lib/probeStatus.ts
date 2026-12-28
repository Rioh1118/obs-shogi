import type { EngineStartFailureKind } from "@/entities/engine";
import { type EnginePreset, hasCurrentDefinitions, probePathOf } from "@/entities/engine-presets";

export type ProbeFailure = {
  kind: EngineStartFailureKind;
  message: string;
  /** 情報を読み込もうとしたエンジンのパス。選択しているエンジンと異なる場合は、表示しない */
  enginePath: string;
};

const RETRY = "「もう一度読み込む」を押してください";

const PROBE_FAILURE_TEXT: Record<EngineStartFailureKind, string> = {
  spawnFailed: `起動できませんでした。エンジンの場所と、実行の権限があるかを確認してから${RETRY}`,
  quarantined: `macOS がまだ開くのを許可していません。システム設定の「プライバシーとセキュリティ」で許可してから${RETRY}`,
  notUsi: `USI エンジンとして応答しませんでした。選んだファイルがエンジン本体かを確認してから${RETRY}`,
  exitedEarly: `応答の途中で終了しました。エンジンが要るファイル（評価関数・ライブラリ）が隣にあるかを確認してから${RETRY}`,
  evalTypeMismatch: `評価関数の型がこのエンジンと合いません。評価関数と同じ型の実行ファイルを選択してから${RETRY}`,
  timedOut: `エンジンのファイルを時間内に開けませんでした。置いたドライブ（外付け・ネットワーク上）が応答しているかを確認してから${RETRY}`,
  invalidValue: `エンジンを選択し直すか、${RETRY}`,
  cancelled: `読み込みが取り消されました。${RETRY}`,
  other: `${RETRY}。続くときはアプリを再起動してください`,
  unknown: `${RETRY}。続くときはアプリを再起動してください`,
};

type ProbeStatus = { tone: "muted" | "warn"; text: string; detail: string | null };

/**
 * エンジンの情報の読み込みの状態を示す文を返す。
 *
 * エンジンを選択していない場合と、読み込みが完了して現在のエンジンの情報がある場合は `null` を返す。
 */
export function probeStatusText(
  draft: Pick<EnginePreset, "enginePath" | "definitions" | "definitionsFor" | "reservedNames">,
  probing: boolean,
  failure: ProbeFailure | null,
): ProbeStatus | null {
  if (!draft.enginePath) return null;
  if (probing) return { tone: "muted", text: "エンジンを読み込み中…", detail: null };
  if (failure && failure.enginePath === probePathOf(draft.enginePath)) {
    return {
      tone: "warn",
      text: `エンジンを読み込めませんでした。${PROBE_FAILURE_TEXT[failure.kind]}`,
      detail: failure.message || null,
    };
  }
  if (!hasCurrentDefinitions(draft)) {
    return { tone: "muted", text: "エンジンをまだ読み込んでいません。", detail: null };
  }
  return null;
}
