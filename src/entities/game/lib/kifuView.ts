import type { Color } from "@/shared/lib/shogi/values";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { buildNextOptions } from "@/entities/kifu/lib/buildNextOptions";
import { countMovesToDelete } from "@/entities/kifu/lib/branchEdit";
import { readKifuHeaderFields, type KifuHeaderForm } from "@/entities/kifu/lib/kifuHeaderFields";
import { playerNames, type PlayerNames } from "@/entities/kifu/lib/playerNames";
import { readableMove } from "@/entities/kifu/lib/readableMove";
import type { BranchOption, DeleteQuery } from "@/entities/kifu/model/branch";
import type { CursorPath, PlannedCursor } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { PiecePlacement } from "../model/types";
import { copyPieces } from "./cursorView";
import { buildStreamRowsFromCursor, type StreamRow } from "./streamRows";

/** 本譜の1手。添字が手数で、0 は開始局面 */
export type MainLineMove = {
  /** 手の名前。開始局面は空 */
  text: string;
  /** 指した側。投了などの指し手の無い要素は `null` */
  side: "sente" | "gote" | null;
  comments: readonly string[];
};

/** 局面の見本に描く局面。`nodeId` は再生器が付けた局面の識別子 */
type PreviewPosition = PiecePlacement & { tesuu: number; turn: Color; nodeId: string };

/** 局面の移動の見本。指す局面と、そこから指せる候補 */
type PositionPreview = {
  previewData: PreviewPosition;
  options: BranchOption[];
};

/**
 * 盤に出ている棋譜から、棋譜の全体かヘッダを読む画面が出す値を作る関数の組。
 *
 * 画面は棋譜の中身も再生器も受け取らず、ここが返す値だけを読む。値を作るのは呼んだときで、
 * レンダの中で呼べば、投げた画面の `AppErrorBoundary` が受ける。
 */
export type KifuView = {
  /**
   * 棋譜の一覧の行を、カーソルの計画どおりに降りながら末尾まで組む
   *
   * @throws {Error} 盤上で再生できない手に当たったとき（{@link buildStreamRowsFromCursor}）
   */
  streamRows(
    cursor: PlannedCursor | null,
    isHiddenCommentLine?: (line: string) => boolean,
  ): StreamRow[];
  /** `cursor` の局面の見本と、次の手の候補。辿れなければ `null` */
  previewAt(cursor: CursorPath): PositionPreview | null;
  /** 本譜の手。分岐は読まない */
  mainLine(): MainLineMove[];
  /**
   * 分岐の削除で消える手数
   *
   * @throws {Error} 消す対象を解決できないとき（`countMovesToDelete`）
   */
  movesToDelete(query: DeleteQuery): number;
  playerNames(): PlayerNames;
  /** 棋譜の情報のダイアログに詰める、ヘッダの欄の値 */
  headerForm(): KifuHeaderForm;
};

/**
 * 棋譜から {@link KifuView} を作る。**`jkf` は正規化を通した棋譜（再生器が持つもの）を渡すこと。**
 *
 * どの関数も棋譜を書き換えないので、`jkf` は複製せずに共有する。
 */
export function createKifuView(jkf: JKFData): KifuView {
  return {
    streamRows: (cursor, isHiddenCommentLine) =>
      buildStreamRowsFromCursor(buildPlayer(jkf, null), cursor, isHiddenCommentLine),
    previewAt: (cursor) => {
      // 盤上で再生できない手を含む棋譜（正規化に失敗して未正規化のまま開いたもの）では `goto` が投げる
      let player;
      try {
        player = buildPlayer(jkf, cursor);
      } catch {
        return null;
      }
      return {
        previewData: {
          ...copyPieces(player.shogi),
          tesuu: player.tesuu,
          turn: player.shogi.turn,
          nodeId: player.getTesuuPointer(cursor.tesuu),
        },
        options: buildNextOptions(player),
      };
    },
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
