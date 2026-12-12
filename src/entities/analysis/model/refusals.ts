/**
 * 解析が利用者に返す断りの文
 *
 * 分岐ごとに1本ずつ持つ。復帰の手が違うものを同じ文にすると、帯（`AnalysisRefusalBridge`）が
 * もう一度押すのか起動し直すのかを選べない。どの文も次に何をすればよいかで終える。
 *
 * **足したら `docs/state-transitions/analysis.md` の ※15 にも分岐を足すこと。**
 * `src/__tests__/analysisRefusals.test.ts` が突き合わせる。
 *
 * @packageDocumentation
 */

/** ▶ の開始を Rust が断った */
export const START_REFUSED_MESSAGE = "検討を開始できませんでした。再起動してください。";
/** 盤を動かした後や、エンジンが戻った後の自動の開始を Rust が断った */
export const RESTART_FAILED_MESSAGE = "検討を再開できませんでした。再起動してください。";

/**
 * 解析結果の購読に失敗した（E12、F-4）。購読を張り直す経路が無く、結果が二度と届かないので、
 * 復帰はアプリの起動し直し
 */
export const LISTENERS_FAILED_MESSAGE = "検討の結果を受け取れません。アプリを再起動してください。";

/** 帯に「再起動」を添える断り。エンジンを起動し直せば直る見込みがあるものだけ */
const RESTART_REFUSALS: ReadonlySet<string> = new Set([
  START_REFUSED_MESSAGE,
  RESTART_FAILED_MESSAGE,
]);

export const refusalNeedsRestart = (refusal: string) => RESTART_REFUSALS.has(refusal);
