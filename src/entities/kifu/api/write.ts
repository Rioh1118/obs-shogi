import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { writeKifuToFile } from "@/entities/kifu/api/tauri";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { JKFData } from "@/entities/kifu/model/jkf";

const writesInFlightByPath = new Map<string, Set<Promise<unknown>>>();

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
  const inFlight = writesInFlightByPath.get(filePath) ?? new Set();
  const write =
    inFlight.size === 0
      ? writeOnce(jkf, filePath, format)
      : Promise.allSettled(inFlight).then(() => writeOnce(jkf, filePath, format));
  inFlight.add(write);
  writesInFlightByPath.set(filePath, inFlight);
  void write.then(() => {
    inFlight.delete(write);
    if (inFlight.size === 0 && writesInFlightByPath.get(filePath) === inFlight) {
      writesInFlightByPath.delete(filePath);
    }
  });
  return write;
}

/**
 * 呼び出した時点で実行中の、`filePath` への `saveKifuToFile` の書き込みが、全部完了するまで待つ。
 * 書き込みの成否は返さない。待っている間に開始した書き込みは待たない
 */
export async function writesToFileSettled(filePath: string): Promise<void> {
  await Promise.allSettled(writesInFlightByPath.get(filePath) ?? []);
}

async function writeOnce(
  jkf: JKFData,
  filePath: string,
  format: KifuFormat,
): AsyncResult<void, string> {
  try {
    const res = await writeKifuToFile(jkf, filePath, format);
    if (!res.success) {
      return Err(res.error || "ファイル書き込みに失敗しました");
    }
    return Ok(undefined);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Err(msg || "ファイル書き込みに失敗しました");
  }
}
