import { invoke } from "@tauri-apps/api/core";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import { asBookError } from "@/entities/book/api/error";
import type { BookError, BookInfo, BookLine, BookMove } from "@/entities/book/model/types";

// TODO(#197): 定跡を開く処理に、時間の上限、進捗の表示、中断の操作を追加する
export function openBookFile(path: string): AsyncResult<BookInfo, BookError> {
  return invokeBook(() => invoke<BookInfo>("open_book", { input: { path } }));
}

/** 局面に登録された指し手を返す。局面が定跡にない場合は、失敗ではなく空の配列を返す */
export function lookupBookMoves(handle: number, sfen: string): AsyncResult<BookMove[], BookError> {
  return invokeBook(() => invoke<BookMove[]>("lookup_book_moves", { input: { handle, sfen } }));
}

/**
 * `moves` のそれぞれの指し手から、定跡に登録されている限り手順をたどった結果を、`moves` と同じ
 * 順序で返す
 */
export function walkBookLines(
  handle: number,
  sfen: string,
  moves: readonly string[],
): AsyncResult<BookLine[], BookError> {
  return invokeBook(() =>
    invoke<BookLine[]>("walk_book_lines", { input: { handle, sfen, moves: [...moves] } }),
  );
}

export function closeBook(handle: number): AsyncResult<void, BookError> {
  return invokeBook(() => invoke<void>("close_book", { input: { handle } }));
}

/** Rust が開いている定跡を全部返す。WebView を読み込み直す前に開いた定跡も含む */
export function listBooks(): AsyncResult<BookInfo[], BookError> {
  return invokeBook(() => invoke<BookInfo[]>("list_books"));
}

async function invokeBook<T>(run: () => Promise<T>): AsyncResult<T, BookError> {
  try {
    return Ok(await run());
  } catch (e) {
    return Err(asBookError(e));
  }
}
