import type { BookRow } from "@/entities/book/lib/rows";
import type { BookFailure, BookViewState } from "@/entities/book/model/types";
import type { BookInfo } from "@/shared/api/wire.gen";

/** 最後に検索した局面と、その結果。`rows` は、検索に失敗した場合に `null` である */
type Looked = {
  handle: number;
  sfen: string;
  rows: readonly BookRow[] | null;
};

export type BookState = {
  /** 開いている定跡。別の定跡を開いている途中も、開き終わるまでは前の定跡である */
  info: BookInfo | null;
  /** 開いている途中の定跡のパス */
  opening: string | null;
  looked: Looked | null;
  failure: BookFailure | null;
};

export const CLOSED: BookState = { info: null, opening: null, looked: null, failure: null };

/** `sfen` の局面を表示する画面の状態を返す。別の局面または別の定跡を検索した結果は使用しない */
export function viewOf(
  { info, opening, looked }: Omit<BookState, "failure">,
  sfen: string | null,
): BookViewState {
  if (opening !== null) return { kind: "opening", path: opening };
  if (info === null) return { kind: "closed" };
  if (sfen === null) return { kind: "noPosition" };
  if (looked?.handle !== info.handle || looked.sfen !== sfen) return { kind: "looking" };
  if (looked.rows === null) return { kind: "unavailable" };
  return looked.rows.length === 0 ? { kind: "absent" } : { kind: "rows", rows: looked.rows };
}
