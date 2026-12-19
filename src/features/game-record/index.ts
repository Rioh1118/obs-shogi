/**
 * 対局の記録の書き手。対局で決まった手を、記録先の棋譜ファイルへ手ごとの消費時間つきで書く。
 *
 * 対局中、記録先のファイルを書くのはここだけで、盤は保存しない（`docs/spec/features/game-play.md` の
 * 「書く時と、書く者」）。盤が記録先を開いている間は、書いた中身を `GameRecordBridge` が盤に出す。
 *
 * まだ無いものは、仕様の「どこに何があるか」の記録の書き手の行。
 */
export { GameRecordProvider } from "@/features/game-record/model/provider";
export { useGameRecord } from "@/features/game-record/model/useGameRecord";
export { GameRecordBridge } from "@/features/game-record/ui/GameRecordBridge";
// 記録先の名前の見本。読み手は開始のダイアログ（`widgets/game-start`）
export { recordFileNamePreview } from "@/features/game-record/lib/recordFileName";
// 記録先を開いたときの盤の向き。読み手は `app/providers/bridges/BoardOrientationBridge`
export { recordStartPov } from "@/features/game-record/lib/recordOrientation";
// 盤が記録先を開いているかと、記録先を開く操作。読み手は駒台の脇の時計と対局のタブ
export { useRecordOnBoard } from "@/features/game-record/model/useRecordOnBoard";
// 書き手が書く読み筋のコメントの行か。読み手は、人対エンジンの間それを隠す `app/providers/gates/GameMoveGate`
export { isSearchCommentLine } from "@/features/game-record/lib/searchComment";
// 読み筋のコメントの評価値を読む。読み手は推移のタブのグラフ（`widgets/eval-trend`）
export {
  searchCommentValue,
  type SearchCommentValue,
} from "@/features/game-record/lib/searchComment";
