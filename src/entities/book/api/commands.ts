import { invoke } from "@tauri-apps/api/core";

import { asBookError } from "@/entities/book/api/error";
import type {
  BookError,
  BookHandleInput,
  BookInfo,
  BookLine,
  BookMove,
  LookupBookMovesInput,
  OpenBookInput,
  WalkBookLinesInput,
} from "@/shared/api/wire.gen";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

async function call<T>(
  ...args: [command: string, args?: { input: object }]
): AsyncResult<T, BookError> {
  try {
    return Ok(await invoke<T>(...args));
  } catch (e) {
    return Err(asBookError(e));
  }
}

// TODO(#197): 定跡を開く処理に、時間の上限、進捗の表示、中断の操作を追加する
export function openBookFile(path: string): AsyncResult<BookInfo, BookError> {
  return call("open_book", { input: { path } satisfies OpenBookInput });
}

/** 局面に登録された指し手を返す。局面が定跡にない場合は、失敗ではなく空の配列を返す */
export function lookupBookMoves(handle: number, sfen: string): AsyncResult<BookMove[], BookError> {
  return call("lookup_book_moves", { input: { handle, sfen } satisfies LookupBookMovesInput });
}

/**
 * `moves` のそれぞれの指し手から、定跡に登録されている限り手順をたどった結果を、`moves` と同じ
 * 順序で返す
 */
export function walkBookLines(
  handle: number,
  sfen: string,
  moves: string[],
): AsyncResult<BookLine[], BookError> {
  return call("walk_book_lines", { input: { handle, sfen, moves } satisfies WalkBookLinesInput });
}

export function closeBook(handle: number): AsyncResult<void, BookError> {
  return call("close_book", { input: { handle } satisfies BookHandleInput });
}

/** Rust が開いている定跡を全部返す。WebView を読み込み直す前に開いた定跡も含む */
export function listBooks(): AsyncResult<BookInfo[], BookError> {
  return call("list_books");
}
