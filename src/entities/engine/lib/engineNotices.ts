import type { UnresponsiveReason } from "../api/rust-types";
import type { EnginePhase } from "../model/types";
import type { EngineStartFailure, EngineStartFailureKind } from "./engineFailure";

/**
 * 起動中のまま、この時間が過ぎたら「時間が掛かっている」帯を出す（`EngineFailureBridge`）。
 *
 * `readyok` の待ちに上限は無い（DNN 系の初回の読み込みに上限を置けない。`startAnalysisEngine`）。
 * 帯が無いと、`readyok` を返さないエンジンを選んだときに起動中のまま何も出ず、止める経路も無い。
 * 30秒は、NNUE 系の評価関数の読み込み（数秒〜十数秒）を越え、人が「反応が無い」と判断する前に出る長さ
 */
export const SLOW_START_MS = 30_000;

/** 起動した後で動かなくなった帯の tier と文 */
type EngineStoppedNotice = { tier: "warning" | "danger"; title: string; body: string };

/** プロセスが自分で終わった（`docs/spec/features/engine-standardization.md` の V7） */
const ENGINE_EXITED_NOTICE: EngineStoppedNotice = {
  tier: "danger",
  title: "エンジンが終了しました",
  body: "再起動してください。続けて起きるときは設定でエンジンと評価関数を確認してください。",
};

/** 指示が通らない（`docs/spec/features/engine-standardization.md` の V6）。理由ごとに文が違う */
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

/** 帯1枚ぶんの tier、本文、「もう一度起動」を出すか */
type EngineStartFailureNotice = {
  tier: "warning" | "danger";
  body: string;
  retry: boolean;
};

/** 原因が設定にしか無い種類の結び。設定を直したときだけ自動で起動し直す（`lifecycleStepOf`） */
const FIX_SETTINGS = "設定を直せば自動でもう一度起動します。";

/**
 * 原因が設定の外にもありうる種類の結び。直した場所で起動し直す経路が違う。
 * 設定を直すと自動で起動し直すが、ファイル、権限、ドライブを直しても設定は変わらないので
 * 自動では起動しない。押す場所を書いておかないと、直し終えた利用者が行き止まりになる
 */
const TWO_WAYS =
  "設定を直したときは自動で、ファイルや権限・ドライブを直したときは「もう一度起動」で再起動します。";

/** 原因を言えない失敗の文。Rust の `other` もフロントの `unknown` も、利用者がすることは同じ */
const UNIDENTIFIED_FAILURE_NOTICE: EngineStartFailureNotice = {
  tier: "danger",
  body:
    "検討はできません。「設定」の「エンジン管理」タブで、選んでいるプリセットの" +
    "エンジンと評価関数の場所を確認してください。" +
    TWO_WAYS +
    "それでも起動しないときは、アプリを再起動してください。",
  retry: true,
};

/**
 * 評価関数の型がエンジンと合わないときの本文。型を読めていれば添える
 * （`docs/spec/features/eval-files.md` の AC-E6）
 */
function evalTypeMismatchBody(evalType: string | null): string {
  const type = evalType ? `（${evalType}）` : "";
  return (
    `評価関数の型${type}がこのエンジンと合いません。` +
    "「設定」の「エンジン管理」タブで、評価関数と同じ型の実行ファイルを選択してください。"
  );
}

/**
 * 起動の失敗の種類ごとに、帯の tier、本文、「もう一度起動」を出すかを決めた表。
 * 判断の出典はここ1つで、他の doc は種類を列挙せずここを指す。
 *
 * `Record` なので、種類が増えたのに書き足し忘れると tsc が落ちる。
 * Rust の種類が TS の union に届いていることは `startFailureKindWire.test.ts` が見る。
 *
 * **tier と「もう一度起動」は別の軸で決める。**
 * - tier: 同じ操作をもう一度で直る見込みがあれば `warning`、利用者が何かを直す
 *   必要があれば `danger`（`quarantined` は macOS の許可が要るので `danger`）
 * - 「もう一度起動」: 押す意味が残る種類に出す。原因が設定の外にもありうる種類
 *   （実行権限、置いたファイル、ドライブ、macOS の許可）は、そこを直しても設定が変わらず
 *   自動では起動しないので、押すボタンが要る。出さないのは、値そのものが原因で設定を直す以外に
 *   道が無い `invalidValue` だけ（押しても必ず同じ結果になる。`failure-surfacing.md` の F-9）
 */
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
  // 型は帯を組むときに添える（`engineFailureNoticeOf`）。同じ場所の `nn.bin` を置き換えて直すことも
  // でき、そのとき設定は変わらないので「もう一度起動」を出す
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
  // 利用者が「起動を中止」を押したとき（`cancelStart`）。フロントが別の設定へ移って止めたときは
  // 番号が古いので帯まで届かない（`provider.tsx` の `lastRequestRef`）
  cancelled: {
    tier: "warning",
    body: "エンジンの起動を中止しました。もう一度起動するか、設定を開いてプリセットを選択し直してください。",
    retry: true,
  },
  other: UNIDENTIFIED_FAILURE_NOTICE,
  unknown: UNIDENTIFIED_FAILURE_NOTICE,
};

/** 帯の見出し。起動の失敗はどの種類も同じ */
const START_FAILURE_TITLE = "エンジンを起動できませんでした";

/** 選んだプリセットのエンジンが未設定 */
const PRESET_INCOMPLETE_NOTICE: EngineStoppedNotice = {
  tier: "warning",
  title: START_FAILURE_TITLE,
  body: "選んでいるプリセットのエンジンが設定されていません。「設定」の「エンジン管理」タブで確認してください。",
};

/** いまのエンジンの状態が出す文。帯と操作列のポップオーバーが同じ文を出す */
export type EngineFailureNotice = EngineStoppedNotice & {
  /** 「もう一度起動」を出すか */
  retry: boolean;
  /** 起動の失敗か（ボタンの語が `もう一度起動` になる） */
  startFailure: boolean;
};

type NoticeInputs = {
  phase: EnginePhase;
  error: EngineStartFailure | null;
  unresponsiveReason: UnresponsiveReason | null;
  presetIncomplete: boolean;
};

/** 文を出す状態でなければ `null` */
export function engineFailureNoticeOf({
  phase,
  error,
  unresponsiveReason,
  presetIncomplete,
}: NoticeInputs): EngineFailureNotice | null {
  if (phase === "exited") return { ...ENGINE_EXITED_NOTICE, retry: true, startFailure: false };
  if (phase === "unresponsive") {
    const notice = ENGINE_UNRESPONSIVE_NOTICES[unresponsiveReason ?? "noAnswer"];
    return { ...notice, retry: true, startFailure: false };
  }
  if (phase === "error") {
    const { tier, body, retry } = ENGINE_START_FAILURE_NOTICES[error?.kind ?? "unknown"];
    const shown =
      error?.kind === "evalTypeMismatch" ? evalTypeMismatchBody(error.evalType ?? null) : body;
    return { tier, title: START_FAILURE_TITLE, body: shown, retry, startFailure: true };
  }
  if (presetIncomplete) return { ...PRESET_INCOMPLETE_NOTICE, retry: false, startFailure: true };
  return null;
}
