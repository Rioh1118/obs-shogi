import {
  closeBook,
  listBooks,
  lookupBookMoves,
  openBookFile,
  walkBookLines,
} from "@/entities/book/api/commands";
import { attachLines, failedRows, pendingRows, type BookRow } from "@/entities/book/lib/rows";
import { CLOSED, type BookState } from "@/entities/book/model/bookState";
import type { BookFailure, BookOperations } from "@/entities/book/model/types";
import type { BookInfo } from "@/shared/api/wire.gen";
import { Ok } from "@/shared/lib/result";

/**
 * 1つの定跡を開いて、検索する操作。
 *
 * - `lookUp`: `book` の `sfen` の局面を検索する。返した関数を呼び出した後に届いた結果は、破棄する
 * - `closeLeftovers`: Rust が開いたままの定跡を全部閉じる。定跡を開く前に呼び出す
 * - `dispose`: 開いている定跡を閉じる。開いている途中の定跡は、開いた後に閉じる
 */
export type BookSession = BookOperations & {
  lookUp: (book: BookInfo, sfen: string) => () => void;
  closeLeftovers: () => Promise<void>;
  dispose: () => void;
};

/** 状態が変わるたびに、新しい状態を `publish` に渡す */
export function createBookSession(publish: (state: BookState) => void): BookSession {
  let state = CLOSED;
  let latestOpen = 0;

  const replace = (next: BookState) => {
    state = next;
    publish(next);
  };
  const update = (changed: Partial<BookState>) => replace({ ...state, ...changed });

  const discard = (book: BookInfo | null) => {
    if (book) void closeBook(book.handle); // async-result-ignored: 画面に表示していない定跡なので、失敗を表示する場所がない
  };

  const lookUpAndWalk = async (book: BookInfo, sfen: string, isStale: () => boolean) => {
    const { handle } = book;
    const show = (rows: BookRow[] | null, failure: BookFailure | null) =>
      update({ looked: { handle, sfen, rows }, failure: failure ?? state.failure });

    const found = await lookupBookMoves(handle, sfen);
    if (isStale()) return;
    if (!found.success) {
      const failure: BookFailure = { origin: "lookup", error: found.error };
      if (found.error.code === "invalid_handle") update({ info: null, looked: null, failure });
      else show(null, failure);
      return;
    }

    const moves = found.data;
    show(pendingRows(moves), null);
    if (moves.length === 0) return;

    const usiMoves = moves.map((move) => move.usiMove);
    const walked = await walkBookLines(handle, sfen, usiMoves);
    if (isStale()) return;
    if (walked.success) show(attachLines(moves, walked.data), null);
    else show(failedRows(moves), { origin: "walk", error: walked.error });
  };

  return {
    openBook: async (path) => {
      latestOpen += 1;
      const thisOpen = latestOpen;
      update({ opening: path, failure: null });

      const opened = await openBookFile(path);
      if (thisOpen !== latestOpen) {
        if (opened.success) discard(opened.data);
        return Ok(null);
      }
      if (opened.success) {
        discard(state.info);
        update({ opening: null, info: opened.data });
      } else {
        update({ opening: null, failure: { origin: "open", error: opened.error } });
      }
      return opened;
    },

    close: () => {
      latestOpen += 1;
      discard(state.info);
      replace(CLOSED);
    },

    reportError: (error) => update({ failure: { origin: "external", error } }),

    lookUp: (book, sfen) => {
      let isCancelled = false;
      const isStale = () => isCancelled || state.info?.handle !== book.handle;

      if (state.failure) update({ failure: null });
      void lookUpAndWalk(book, sfen, isStale);

      return () => {
        isCancelled = true;
      };
    },

    closeLeftovers: async () => {
      const leftovers = await listBooks();
      if (!leftovers.success) return;
      for (const { handle } of leftovers.data) {
        await closeBook(handle); // async-result-ignored: 再読み込みの前に開いた定跡なので、失敗しても、利用者が実行できる操作がない
      }
    },

    dispose: () => {
      latestOpen += 1;
      discard(state.info);
    },
  };
}
