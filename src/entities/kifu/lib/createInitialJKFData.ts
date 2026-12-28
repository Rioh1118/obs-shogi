import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuCreationOptions } from "@/entities/kifu/model/kifu";
import { editorTextToLines } from "@/entities/kifu/lib/comment";

/**
 * 指し手がない棋譜を作成する。`initialPosition.data` は、`preset` が `OTHER` の場合だけ使用する。
 * `comment` は、開始局面の指し手のコメントになる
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
