import type { UnresponsiveReason } from "@/entities/engine/api/rust-types";
import type { EnginePhaseState } from "@/entities/engine/model/types";
import type { EngineStartFailureKind } from "@/entities/engine/lib/engineFailure";

/** 起動の時間が長いことを通知するまでの時間（ミリ秒） */
export const SLOW_START_MS = 30_000;

type EngineStoppedNotice = { tier: "warning" | "danger"; title: string; body: string };

const ENGINE_EXITED_NOTICE: EngineStoppedNotice = {
  tier: "danger",
  title: "エンジンが終了しました",
  body: "再起動してください。続けて起きるときは設定でエンジンと評価関数を確認してください。",
};

const ENGINE_UNRESPONSIVE_NOTICES: Record<UnresponsiveReason, EngineStoppedNotice> = {
  noAnswer: {
    tier: "warning",
    title: "エンジンが中断の指示に応答しません",
    body: "再起動してください。",
  },
  unwritable: {
    tier: "warning",
    title: "エンジンに指示を送信できません",
    body: "再起動してください。",
  },
};

type EngineStartFailureNotice = {
  tier: "warning" | "danger";
  body: string;
  retry: boolean;
};

const FIX_SETTINGS = "設定を直せば自動でもう一度起動します。";

const TWO_WAYS =
  "設定を直したときは自動で、ファイルや権限・ドライブを直したときは「もう一度起動」で再起動します。";

const UNIDENTIFIED_FAILURE_NOTICE: EngineStartFailureNotice = {
  tier: "danger",
  body:
    "検討はできません。「設定」の「エンジン管理」タブで、選んでいるプリセットの" +
    "エンジンと評価関数の場所を確認してください。" +
    TWO_WAYS +
    "それでも起動しないときは、アプリを再起動してください。",
  retry: true,
};

function evalTypeMismatchBody(evalType: string | null): string {
  const type = evalType ? `（${evalType}）` : "";
  return (
    `評価関数の型${type}がこのエンジンと合いません。` +
    "「設定」の「エンジン管理」タブで、評価関数と同じ型の実行ファイルを選択してください。"
  );
}

/** 起動の失敗の種類ごとの、通知の種類、本文、「もう一度起動」を表示するかどうか */
export const ENGINE_START_FAILURE_NOTICES: Record<
  EngineStartFailureKind,
  EngineStartFailureNotice
> = {
  spawnFailed: {
    tier: "danger",
    body:
      "エンジンの実行ファイルを開けませんでした。「設定」の「エンジン管理」タブで、選んでいるプリセットの" +
      "エンジンの場所と、そのファイルに実行の権限があるかを確認してください。" +
      TWO_WAYS,
    retry: true,
  },
  quarantined: {
    tier: "danger",
    body:
      "macOS がこのエンジンの実行を許可していません。システム設定の「プライバシーとセキュリティ」で" +
      "このエンジンを許可してから、「もう一度起動」を押してください。",
    retry: true,
  },
  notUsi: {
    tier: "danger",
    body:
      "選んだファイルは将棋エンジン（USI）として応答しませんでした。「設定」の「エンジン管理」タブで、" +
      "選んでいるプリセットのエンジンの場所を確認してください。" +
      TWO_WAYS,
    retry: true,
  },
  exitedEarly: {
    tier: "danger",
    body:
      "エンジンが準備の途中で終了しました。「設定」の「エンジン管理」タブで、エンジンと評価関数の場所と、" +
      "エンジンに必要なファイルが揃っているかを確認してください。" +
      TWO_WAYS,
    retry: true,
  },
  evalTypeMismatch: {
    tier: "danger",
    body: evalTypeMismatchBody(null),
    retry: true,
  },
  timedOut: {
    tier: "warning",
    body:
      "エンジンが時間内に起動しませんでした。エンジンを置いたドライブ（外付け・ネットワーク上）が" +
      "応答しているかを確認して、もう一度起動してください。",
    retry: true,
  },
  invalidValue: {
    tier: "danger",
    body:
      "選んでいるプリセットの設定値か評価関数・定跡のパスに、エンジンへ送れない文字（改行など）か長すぎる値が含まれています。" +
      "「設定」の「エンジン管理」タブでプリセットを直してください。" +
      FIX_SETTINGS,
    retry: false,
  },
  cancelled: {
    tier: "warning",
    body: "エンジンの起動を中止しました。もう一度起動するか、設定を開いてプリセットを選択し直してください。",
    retry: true,
  },
  other: UNIDENTIFIED_FAILURE_NOTICE,
  unknown: UNIDENTIFIED_FAILURE_NOTICE,
};

const START_FAILURE_TITLE = "エンジンを起動できませんでした";

const PRESET_INCOMPLETE_NOTICE: EngineStoppedNotice = {
  tier: "warning",
  title: START_FAILURE_TITLE,
  body: "選んでいるプリセットのエンジンが設定されていません。「設定」の「エンジン管理」タブで確認してください。",
};

/**
 * エンジンの状態の通知。`retry` は、起動し直すボタンを表示するかどうかを示す。`startFailure` は、
 * 起動の失敗であるかどうかを示す
 */
export type EngineFailureNotice = EngineStoppedNotice & {
  retry: boolean;
  startFailure: boolean;
};

type NoticeInputs = EnginePhaseState & { presetIncomplete: boolean };

/** エンジンの状態に対応する通知を返す。通知が不要な状態の場合は `null` を返す */
export function engineFailureNoticeOf(engine: NoticeInputs): EngineFailureNotice | null {
  switch (engine.phase) {
    case "exited":
      return { ...ENGINE_EXITED_NOTICE, retry: true, startFailure: false };
    case "unresponsive":
      return {
        ...ENGINE_UNRESPONSIVE_NOTICES[engine.unresponsiveReason],
        retry: true,
        startFailure: false,
      };
    case "error": {
      const { error } = engine;
      const { tier, body, retry } = ENGINE_START_FAILURE_NOTICES[error.kind];
      const shown =
        error.kind === "evalTypeMismatch" ? evalTypeMismatchBody(error.evalType ?? null) : body;
      return { tier, title: START_FAILURE_TITLE, body: shown, retry, startFailure: true };
    }
  }
  if (engine.presetIncomplete) {
    return { ...PRESET_INCOMPLETE_NOTICE, retry: false, startFailure: true };
  }
  return null;
}
