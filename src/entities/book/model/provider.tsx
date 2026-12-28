import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Ok, type AsyncResult } from "@/shared/lib/result";
import {
  closeBook,
  listBooks,
  lookupBookMoves,
  openBookFile,
  walkBookLines,
} from "@/entities/book/api/commands";
import { attachLines, failedRows, pendingRows, type BookRow } from "@/entities/book/lib/rows";
import {
  BookContext,
  type BookContextType,
  type BookFailure,
  type BookViewState,
} from "@/entities/book/model/context";
import type { BookError, BookInfo } from "@/entities/book/model/types";

type Props = {
  children: ReactNode;
  currentSfen: string | null;
};

type Looked = {
  handle: number;
  sfen: string;
  rows: BookRow[] | null;
};

function viewState(input: {
  info: BookInfo | null;
  opening: string | null;
  looked: Looked | null;
  currentSfen: string | null;
}): BookViewState {
  const { info, opening, looked, currentSfen } = input;

  if (opening !== null) return { kind: "opening", path: opening };
  if (info === null) return { kind: "closed" };
  if (currentSfen === null) return { kind: "noPosition" };

  if (looked === null || looked.handle !== info.handle || looked.sfen !== currentSfen) {
    return { kind: "looking" };
  }

  if (looked.rows === null) return { kind: "unavailable" };
  if (looked.rows.length === 0) return { kind: "absent" };
  return { kind: "rows", rows: looked.rows };
}

/**
 * 開いている定跡を1つ保持して、現在の局面を検索した結果を `useBook` に提供する。
 *
 * `currentSfen` には、指し手の一覧（`moves`）を含まない局面を渡す。含む場合は、Rust が検索を
 * 拒否する。アンマウントされた場合は、開いている定跡を閉じる。
 */
export function BookProvider({ children, currentSfen }: Props) {
  const [info, setInfo] = useState<BookInfo | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [looked, setLooked] = useState<Looked | null>(null);
  const [failure, setFailure] = useState<BookFailure | null>(null);

  const infoRef = useRef<BookInfo | null>(null);
  const openSeqRef = useRef(0);

  const setBook = useCallback((next: BookInfo | null) => {
    infoRef.current = next;
    setInfo(next);
  }, []);

  useEffect(() => {
    void (async () => {
      const orphans = await listBooks();
      if (!orphans.success) return;

      for (const orphan of orphans.data) {
        await closeBook(orphan.handle); // async-result-ignored: 再読み込みの前に開いた定跡なので、失敗しても、利用者が実行できる操作がない
      }
    })();

    return () => {
      openSeqRef.current += 1;
      const open = infoRef.current;
      if (open) void closeBook(open.handle); // async-result-ignored: アンマウントされた後なので、失敗を表示する場所がない
    };
  }, []);

  useEffect(() => {
    if (!info || !currentSfen) return;

    let cancelled = false;
    setFailure(null);

    const handle = info.handle;
    const sfen = currentSfen;

    const stale = () => cancelled || infoRef.current?.handle !== handle;

    void (async () => {
      const found = await lookupBookMoves(handle, sfen);
      if (stale()) return;

      if (!found.success) {
        setFailure({ origin: "lookup", error: found.error });
        if (found.error.code === "invalid_handle") {
          setBook(null);
          setLooked(null);
          return;
        }
        setLooked({ handle, sfen, rows: null });
        return;
      }

      const moves = found.data;
      setLooked({ handle, sfen, rows: pendingRows(moves) });

      if (moves.length === 0) return;

      const walked = await walkBookLines(
        handle,
        sfen,
        moves.map((move) => move.usiMove),
      );
      if (stale()) return;

      if (!walked.success) {
        setFailure({ origin: "walk", error: walked.error });
        setLooked({ handle, sfen, rows: failedRows(moves) });
        return;
      }

      setLooked({ handle, sfen, rows: attachLines(moves, walked.data) });
    })();

    return () => {
      cancelled = true;
    };
  }, [info, currentSfen, setBook]);

  const openBook = useCallback(
    async (path: string): AsyncResult<BookInfo | null, BookError> => {
      const seq = ++openSeqRef.current;
      setOpening(path);
      setFailure(null);

      const opened = await openBookFile(path);

      if (openSeqRef.current !== seq) {
        if (opened.success) void closeBook(opened.data.handle); // async-result-ignored: 利用者に表示していない定跡なので、失敗しても、利用者が実行できる操作がない
        return Ok(null);
      }

      setOpening(null);

      if (!opened.success) {
        setFailure({ origin: "open", error: opened.error });
        return opened;
      }

      const previous = infoRef.current;
      if (previous) void closeBook(previous.handle); // async-result-ignored: 別の定跡を表示しているので、失敗を表示する場所がない
      setBook(opened.data);

      return opened;
    },
    [setBook],
  );

  const close = useCallback(() => {
    openSeqRef.current += 1;
    setOpening(null);

    const open = infoRef.current;
    if (open) void closeBook(open.handle); // async-result-ignored: 定跡を閉じた画面には、失敗を表示する場所がない
    setBook(null);
    setLooked(null);
    setFailure(null);
  }, [setBook]);

  const reportError = useCallback(
    (error: BookError) => setFailure({ origin: "external", error }),
    [],
  );

  const view = useMemo(
    () => viewState({ info, opening, looked, currentSfen }),
    [info, opening, looked, currentSfen],
  );

  const value = useMemo<BookContextType>(
    () => ({ info, view, failure, openBook, close, reportError }),
    [info, view, failure, openBook, close, reportError],
  );

  return <BookContext.Provider value={value}>{children}</BookContext.Provider>;
}
