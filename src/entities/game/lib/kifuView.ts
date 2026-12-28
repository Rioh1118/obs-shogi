import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { countMovesToDelete } from "@/entities/kifu/lib/branchEdit";
import { readKifuHeaderFields, type KifuHeaderForm } from "@/entities/kifu/lib/kifuHeaderFields";
import { playerNames, type PlayerNames } from "@/entities/kifu/lib/playerNames";
import { readableMove } from "@/entities/kifu/lib/readableMove";
import type { DeleteQuery } from "@/entities/kifu/model/branch";
import type { BranchPlan } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { buildStreamRows, type StreamRow } from "@/entities/game/lib/streamRows";

/**
 * 本譜の1手。`KifuView` の `mainLine` が返す配列の添字が手数で、添字0は開始局面である。
 *
 * 開始局面では `text` が空の文字列になる。`side` の `null` は、開始局面と、投了などの駒を動かさない
 * 手を表す。
 */
export type MainLineMove = {
  text: string;
  side: "sente" | "gote" | null;
  comments: readonly string[];
};

/**
 * 棋譜の全体と棋譜の情報から、画面に表示する値を作成する関数の組。どの関数も、呼び出した時点で値を
 * 作成し、棋譜を変更しない。
 *
 * - `streamRows`: 棋譜の指し手の一覧の行を返す。再生できない指し手がある棋譜では例外を発生させる
 * - `mainLine`: 本譜の手だけを返す。変化は含まない
 * - `movesToDelete`: 変化を削除した場合になくなる指し手の数を返す。削除する変化が棋譜にない場合は
 *   例外を発生させる
 * - `playerNames`: 対局者の名前を返す
 * - `headerForm`: 棋譜の情報のダイアログの初期値を返す
 */
export type KifuView = {
  streamRows(plan: BranchPlan, isHiddenCommentLine?: (line: string) => boolean): StreamRow[];
  mainLine(): MainLineMove[];
  movesToDelete(query: DeleteQuery): number;
  playerNames(): PlayerNames;
  headerForm(): KifuHeaderForm;
};

/**
 * 棋譜から {@link KifuView} を作成する。`jkf` を複製しないで参照する。`jkf` には、`KifuPlayer` が
 * 正規化した棋譜を渡す。
 */
export function createKifuView(jkf: JKFData): KifuView {
  return {
    streamRows: (plan, isHiddenCommentLine) =>
      buildStreamRows(buildPlayer(jkf, null), plan, isHiddenCommentLine),
    mainLine: () =>
      jkf.moves.map((mf, ply) => ({
        text: ply === 0 ? "" : readableMove(mf),
        side: mf.move === undefined ? null : mf.move.color === 0 ? "sente" : "gote",
        comments: mf.comments ?? [],
      })),
    movesToDelete: (query) => countMovesToDelete(jkf, query),
    playerNames: () => playerNames(jkf),
    headerForm: () => readKifuHeaderFields(jkf),
  };
}
