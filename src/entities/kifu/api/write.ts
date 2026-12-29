import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { writeKifuToFile } from "@/entities/kifu/api/tauri";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { JKFData } from "@/entities/kifu/model/jkf";

const WRITE_FAILED = "ファイル書き込みに失敗しました";

const lastWriteByPath = new Map<string, AsyncResult<void, string>>();

/**
 * 棋譜を、指定した形式でファイルに書き込む。例外を発生させないで、失敗を `Err` で返す。`Err` の
 * 文字列は、OS のエラーの英語の文の場合がある。
 *
 * 同じ `filePath` への書き込みは、呼び出した順に、1つずつ実行する。前の書き込みが失敗しても、次の
 * 書き込みを実行する。
 *
 * KIF、KI2、CSA は、JKF の全部の値を保持しない。保存したファイルを読み込んだ棋譜は、`jkf` と
 * 一致しない場合がある。
 */
export function saveKifuToFile(
  jkf: JKFData,
  filePath: string,
  format: KifuFormat,
): AsyncResult<void, string> {
  const previous = lastWriteByPath.get(filePath);
  const write = previous
    ? previous.then(() => writeOnce(jkf, filePath, format))
    : writeOnce(jkf, filePath, format);
  lastWriteByPath.set(filePath, write);
  void write.then(() => {
    if (lastWriteByPath.get(filePath) === write) lastWriteByPath.delete(filePath);
  });
  return write;
}

/**
 * 呼び出した時点で実行中の、`filePath` への `saveKifuToFile` の書き込みが、全部完了するまで待つ。
 * 書き込みの成否は返さない。待っている間に開始した書き込みは待たない
 */
export async function writesToFileSettled(filePath: string): Promise<void> {
  await lastWriteByPath.get(filePath);
}

async function writeOnce(
  jkf: JKFData,
  filePath: string,
  format: KifuFormat,
): AsyncResult<void, string> {
  try {
    const { success, error } = await writeKifuToFile(jkf, filePath, format);
    return success ? Ok(undefined) : Err(error || WRITE_FAILED);
  } catch (e) {
    return Err((e instanceof Error ? e.message : String(e)) || WRITE_FAILED);
  }
}
