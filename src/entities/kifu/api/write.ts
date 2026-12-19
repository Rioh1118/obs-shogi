import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { writeKifuToFile } from "@/entities/kifu/api/tauri";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { JKFData } from "@/entities/kifu/model/jkf";

/** ファイルごとの、走っている書き込み */
const writesInFlightByPath = new Map<string, Set<Promise<unknown>>>();

/**
 * JKF を指定の形式でファイルへ書き出す
 *
 * throw しない。失敗はすべて `Err` に寄せるので、呼び出し側で try/catch を重ねる必要はない。
 * ただし中身は日本語とは限らない。Rust の `atomic_write` が返す OS のエラー
 * （`Permission denied (os error 13)` など）がそのまま入るので、
 * 利用者に出すなら何をしようとして失敗したのかを前後に足すこと。
 *
 * 同じファイルへの書き込みは、呼んだ順に1本ずつ送る。Rust の `atomic_write` は書き先ごとに
 * 1つの一時ファイルを使うので、2本が重なると中身が混ざるか、後の1本が失敗する。
 * 前の書き込みが失敗しても、次の書き込みは送る。
 * 書き込みの後に別の経路で書きたい側が待つなら {@link writesToFileSettled}。
 *
 * この関数が呼ぶ `write_kifu_to_file` は正規化しない（`src-tauri/src/kifu/commands.rs`）。
 * 一方、新規作成の `create_kifu_file` は書く前に Rust 側で正規化する
 * （`src-tauri/src/workspace/commands/kifu.rs`）。同じ JKF でも、作った時と
 * 保存し直した時でファイルの中身が揃わない。
 *
 * KIF / KI2 / CSA への変換は非可逆なので、いずれにせよ書いたファイルを読み直した JKF は
 * 渡した `jkf` と一致するとは限らない。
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
 * 呼んだ時点で `filePath` へ走っている {@link saveKifuToFile} の書き込みが、全部返るまで待つ。
 * 書けたかは問わない。呼んだ後に始まった書き込みは待たない。
 *
 * 返らない書き込みがあると、この約束も返らない。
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
