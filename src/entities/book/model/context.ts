import { createContext } from "react";
import type { AsyncResult } from "@/shared/lib/result";
import type { BookRow } from "@/entities/book/lib/rows";
import type { BookError, BookInfo } from "@/entities/book/model/types";

/**
 * 定跡のビューの本体に表示する内容。
 *
 * - `closed`: 定跡を開いていない
 * - `opening`: 定跡を開いている途中である
 * - `noPosition`: 盤に局面がない
 * - `looking`: 現在の局面を検索している途中である
 * - `rows`: 現在の局面の指し手がある
 * - `absent`: 検索が成功して、局面が定跡にない
 * - `unavailable`: 検索に失敗して、局面が定跡にあるかどうかが不明である
 */
export type BookViewState =
  | { kind: "closed" }
  | { kind: "opening"; path: string }
  | { kind: "noPosition" }
  | { kind: "looking" }
  | { kind: "rows"; rows: readonly BookRow[] }
  | { kind: "absent" }
  | { kind: "unavailable" };

/** 失敗の内容と、失敗した操作。`external` は、`reportError` で設定された失敗である */
export type BookFailure = {
  origin: "open" | "lookup" | "walk" | "external";
  error: BookError;
};

export type BookContextType = {
  info: BookInfo | null;
  view: BookViewState;
  /**
   * 最後の失敗。`view` が `rows` の場合も `null` ではないことがある。次の検索、開く操作、閉じる
   * 操作で `null` になる
   */
  failure: BookFailure | null;

  /**
   * 定跡を開いて、それまで開いていた定跡を閉じる。失敗は `Err` で返して、`failure` にも設定する。
   * 応答を待つ間に `close` または別の `openBook` が呼び出された場合は、開いた定跡を閉じて
   * `Ok(null)` を返す。
   */
  openBook: (path: string) => AsyncResult<BookInfo | null, BookError>;
  close: () => void;
  /** `openBook` の外部で発生した失敗を `failure` に設定する */
  reportError: (error: BookError) => void;
};

export const BookContext = createContext<BookContextType | null>(null);
