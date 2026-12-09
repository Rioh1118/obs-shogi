/**
 * 対局の記録の書き手。対局で決まった手を、記録先の棋譜ファイルへ手ごとの消費時間つきで書く。
 *
 * 対局中、記録先のファイルを書くのはここだけで、盤は保存しない（`docs/spec/features/game-play.md` の
 * 「書く時と、書く者」）。盤が記録先を開いている間は、書いた中身を `GameRecordBridge` が盤に出す。
 *
 * 記録先のファイルを作る所と、記録先への利用者の書き込みを断る所は、まだ無い。
 */
export { GameRecordProvider } from "./model/provider";
export { useGameRecord } from "./model/useGameRecord";
export { GameRecordBridge } from "./ui/GameRecordBridge";
