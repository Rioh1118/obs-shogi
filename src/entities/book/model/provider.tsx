import { useEffect, useMemo, useState, type ReactNode } from "react";

import { createBookSession } from "@/entities/book/model/bookSession";
import { CLOSED, viewOf } from "@/entities/book/model/bookState";
import { BookContext } from "@/entities/book/model/context";
import type { BookContextType } from "@/entities/book/model/types";

/**
 * 開いている定跡を1つ保持して、現在の局面を検索した結果を `useBook` に提供する。
 *
 * `currentSfen` には、指し手の一覧（`moves`）を含まない局面を渡す。含む場合は、Rust が検索を
 * 拒否する。アンマウントされた場合は、開いている定跡を閉じる。
 */
export function BookProvider({
  currentSfen,
  children,
}: {
  currentSfen: string | null;
  children: ReactNode;
}) {
  const [state, setState] = useState(CLOSED);
  const [session] = useState(() => createBookSession(setState));
  const { info, opening, looked, failure } = state;

  useEffect(() => {
    void session.closeLeftovers();
    return session.dispose;
  }, [session]);

  useEffect(() => {
    if (info && currentSfen) return session.lookUp(info, currentSfen);
  }, [session, info, currentSfen]);

  const view = useMemo(
    () => viewOf({ info, opening, looked }, currentSfen),
    [info, opening, looked, currentSfen],
  );

  const value = useMemo<BookContextType>(() => {
    const { openBook, close, reportError } = session;
    return { info, view, failure, openBook, close, reportError };
  }, [session, info, view, failure]);

  return <BookContext.Provider value={value}>{children}</BookContext.Provider>;
}
