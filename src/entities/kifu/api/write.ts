import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { writeKifuToFile } from "@/entities/kifu/api/tauri";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import type { JKFData } from "@/entities/kifu/model/jkf";

const WRITE_FAILED = "ファイルに書き込めませんでした";

const lastWriteByPath = new Map<string, AsyncResult<void, string>>();

type MovingPaths = {
  /** 移動するファイルまたはフォルダのパス */
  from: string;
  /** `from` の移動でパスが変わるファイルかどうかを返す */
  includes: (filePath: string) => boolean;
};

type PathMove = MovingPaths & {
  hasStarted: boolean;
  finished: Promise<void>;
  /** 移動が終わった時点で、待っている書き込みを開始する関数。書き込みを要求した順に並ぶ */
  waiting: ((pathAfter: (filePath: string) => string) => void)[];
};

const moves = new Set<PathMove>();

/**
 * 棋譜を、指定した形式でファイルに書き込む。例外を発生させないで、失敗を `Err` で返す。`Err` の
 * 文字列は、OS のエラーの英語の文の場合がある。
 *
 * 同じ `filePath` への書き込みは、呼び出した順に、1つずつ実行する。前の書き込みが失敗しても、次の
 * 書き込みを実行する。
 *
 * `whileKifuFilesMove` で `filePath` を移動している間は、移動が終わってから、移動した後のパスに書き込む。
 *
 * KIF、KI2、CSA は、JKF の全部の値を保持しない。保存したファイルを読み込んだ棋譜は、`jkf` と
 * 一致しない場合がある。
 */
export function saveKifuToFile(
  jkf: JKFData,
  filePath: string,
  format: KifuFormat,
): AsyncResult<void, string> {
  const move = [...moves].find((m) => m.hasStarted && m.includes(filePath));
  const previous = lastWriteByPath.get(filePath);
  let write: AsyncResult<void, string>;
  if (move) {
    write = new Promise((resolve) => {
      move.waiting.push((pathAfter) => resolve(saveKifuToFile(jkf, pathAfter(filePath), format)));
    });
  } else if (previous) {
    write = previous.then(() => writeOnce(jkf, filePath, format));
  } else {
    write = writeOnce(jkf, filePath, format);
  }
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

/**
 * 棋譜のファイルの名前の変更または移動（`run`）を、同じファイルへの書き込みと重ならないように実行する。
 * 移動するパスが重なる `run` は、呼び出した順に、1つずつ実行する。
 *
 * `paths` に含まれるファイルへの実行中の書き込みが全部完了してから、`run` を開始する。`run` は、ディスクの
 * パスが変わった時点で `moved` を呼び出す。`run` が完了するまでに要求された書き込みは、`moved` に渡した
 * 関数が返すパスに書き込む。`moved` を呼び出さなかった場合は、元のパスに書き込む。
 */
export async function whileKifuFilesMove<T>(
  paths: MovingPaths,
  run: (moved: (pathAfter: (filePath: string) => string) => void) => Promise<T>,
): Promise<T> {
  const overlapping = [...moves].filter((m) => m.includes(paths.from) || paths.includes(m.from));
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const move: PathMove = { ...paths, hasStarted: false, finished, waiting: [] };
  moves.add(move);
  await Promise.all(overlapping.map((m) => m.finished));

  move.hasStarted = true;
  const writesBefore = [...lastWriteByPath].filter(([path]) => move.includes(path));
  let pathAfter = (filePath: string) => filePath;
  try {
    await Promise.all(writesBefore.map(([, write]) => write));
    return await run((next) => {
      pathAfter = next;
    });
  } finally {
    moves.delete(move);
    startWaiting(move, pathAfter);
    finish();
  }
}

function startWaiting(move: PathMove, pathAfter: (filePath: string) => string): void {
  for (const path of lastWriteByPath.keys()) {
    if (move.includes(path)) lastWriteByPath.delete(path);
  }
  for (const start of move.waiting) start(pathAfter);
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
