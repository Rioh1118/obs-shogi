import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";
import { editorTextToLines } from "@/entities/kifu/lib/comment";

/**
 * 対局の情報と開始局面から、手の無い棋譜を作る
 *
 * `moves[0]` は JKF で開始局面の要素なので、手が無くても1つ置く。メモはその要素のコメントになる。
 */
export function createInitialJKFData(options: KifuCreationOptions): JKFData {
  const header: Record<string, string> = {};

  if (options.gameInfo.black) header["先手"] = options.gameInfo.black;
  if (options.gameInfo.white) header["後手"] = options.gameInfo.white;
  if (options.gameInfo.date) header["開始日時"] = options.gameInfo.date;

  const comment = options.comment?.trim() ? editorTextToLines(options.comment) : undefined;

  const jkfData: JKFData = {
    header,
    initial: { preset: options.initialPosition.preset },
    moves: [comment ? { comments: comment } : {}],
  };

  if (options.initialPosition.preset === "OTHER" && options.initialPosition.data) {
    jkfData.initial!.data = options.initialPosition.data;
  }

  return jkfData;
}
