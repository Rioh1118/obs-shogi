import { advanceWithPlan, planByTe } from "@/entities/kifu/lib/advanceWithPlan";
import { readableCurrentMove, readableNextForks } from "@/entities/kifu/lib/readableMove";
import { truncateFrom, type BranchPlan, type ForkPointer } from "@/entities/kifu/model/cursor";
import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

/**
 * 棋譜の指し手の一覧の1行。
 *
 * - `te`: 手数。0は開始局面で、`side` は `"none"` になる
 * - `text`: 分岐の計画に従って進んだ手順の手
 * - `commentCount`、`comment`: 表示するコメントの行の数と、行を改行で連結した本文
 * - `mainText`: 同じ手数の本譜の手
 * - `forkTexts`: 同じ手数の変化の手。添字が `forkIndex` である
 * - `selectedForkIndex`: この行で実際に進んだ変化。本譜の手に進んだ場合は `null`
 * - `branchForkPointers`: `te` より前の変化の選択。変化の入れ替えと削除の指定に使用する
 */
export type StreamRow = {
  te: number;
  side: "sente" | "gote" | "none";
  text: string;
  commentCount: number;
  comment: string;

  mainText: string;
  forkTexts: string[];
  forkCount: number;
  selectedForkIndex: number | null;

  branchForkPointers: ForkPointer[];
};

/**
 * 棋譜の指し手の一覧の行を、分岐の計画に従って開始局面から手順の末尾まで作成する。`player` を手順の
 * 末尾に移動させ、棋譜は変更しない。
 *
 * 計画が棋譜にない変化を指す場合は、その選択を使用しないで進む。`isHiddenCommentLine` が `true` を
 * 返すコメントの行は、数と本文に含めない。
 *
 * TODO(#277): 再生できない指し手がある棋譜でも、その前までの行を表示して、復帰する操作を表示する
 *
 * @throws {Error} 盤で再生できない指し手がある場合
 */
export function buildStreamRows(
  player: KifuPlayer,
  plan: BranchPlan,
  isHiddenCommentLine: (line: string) => boolean = () => false,
): StreamRow[] {
  const visible = (comments: readonly string[] | undefined) =>
    (comments ?? []).filter((line) => !isHiddenCommentLine(line));

  const forkByTe = planByTe(plan);

  const rows: StreamRow[] = [];

  const mf0 = player.currentStream[0];
  const comments0 = visible(mf0?.comments);
  rows.push({
    te: 0,
    side: "none",
    text: "開始局面",
    commentCount: comments0.length,
    comment: comments0.join("\n").trim(),
    mainText: "開始局面",
    forkTexts: [],
    forkCount: 0,
    selectedForkIndex: null,
    branchForkPointers: [],
  });

  let safety = 100000;
  while (safety-- > 0) {
    const te = player.tesuu + 1;
    if (!player.currentStream[te]) break;

    const forkTexts = readableNextForks(player);
    const mainText = (() => {
      const ok = player.forward();
      if (!ok) return "";
      const s = readableCurrentMove(player);
      player.backward();
      return s;
    })();

    const { moved, forkIndex: selectedForkIndex } = advanceWithPlan(player, forkByTe);
    if (!moved) break;

    const mf = player.currentStream[te];
    const mv = mf?.move;

    const side =
      mv?.color === 0 ? "sente" : mv?.color === 1 ? "gote" : te % 2 === 1 ? "sente" : "gote";

    const text = readableCurrentMove(player);

    const branchForkPointers = truncateFrom(plan, te);
    const comments = visible(mf?.comments);
    rows.push({
      te,
      side,
      text,
      commentCount: comments.length,
      comment: comments.join("\n").trim(),
      mainText,
      forkTexts,
      forkCount: forkTexts.length,
      selectedForkIndex,
      branchForkPointers,
    });
  }

  return rows;
}
