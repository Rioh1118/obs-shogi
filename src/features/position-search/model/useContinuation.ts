import { useEffect, useState } from "react";

import { cursorKey, type CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { cursorFromLite, type PositionHit } from "@/entities/search";
import { readContinuation } from "@/features/position-search/lib/readContinuation";
import { KifuCache } from "@/features/position-search/model/kifuCache";

// macOS の設定で最短のキーの繰り返しの間隔は30ミリ秒（15ミリ秒の2倍）なので、押し続けている間は読み込まない。
const READ_DEBOUNCE_MS = 150;

const PREFETCH_DELAY_MS = 300;

/** 続きの指し手の読み込みの状態 */
export type Continuation =
  | { status: "loading" }
  | { status: "failed"; reason: string }
  | { status: "read"; moves: string[] };

const NO_MOVES: Continuation = { status: "read", moves: [] };

type ReadTarget = { abs: string; cursor: CursorPath; key: string };

function readTargetOf(hit: PositionHit | null, abs: string | null): ReadTarget | null {
  if (!hit || !abs) return null;
  const cursor = cursorFromLite(hit.cursor);
  return { abs, cursor, key: `${abs}::${cursorKey(cursor)}` };
}

function usePrefetch(cache: KifuCache, prefetchAbs: string | null, readingAbs: string | null) {
  useEffect(() => {
    if (!prefetchAbs || prefetchAbs === readingAbs || cache.has(prefetchAbs)) return;

    const timer = window.setTimeout(() => {
      void cache.load(prefetchAbs).catch(() => {});
    }, PREFETCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [cache, prefetchAbs, readingAbs]);
}

/**
 * `hit` の局面から先の指し手を、最大 `ply` 手読み込む。`hitAbs` は、`hit` の棋譜のパスである。
 *
 * 選択が `READ_DEBOUNCE_MS` の間変わらない場合に読み込む。読み込んだ棋譜は、アンマウントするまで保持する。
 * `prefetchAbs` の棋譜は、選択が変わらない間に、先に読み込む。
 */
export function useContinuation(
  hit: PositionHit | null,
  hitAbs: string | null,
  prefetchAbs: string | null,
  ply: number,
): Continuation {
  const [cache] = useState(() => new KifuCache());
  const [continuation, setContinuation] = useState(NO_MOVES);

  // 同じ局面を指す間は、同じオブジェクトを保持して、読み込みの effect を実行し直さない。
  const nextTarget = readTargetOf(hit, hitAbs);
  const [target, setTarget] = useState(nextTarget);
  if (nextTarget?.key !== target?.key) setTarget(nextTarget);

  useEffect(() => {
    if (!target) {
      setContinuation(NO_MOVES);
      return;
    }
    const { abs, cursor } = target;
    let isCurrent = true;
    setContinuation({ status: "loading" });

    const read = async () => {
      let jkf: JKFData;
      try {
        ({ jkf } = await cache.load(abs));
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        if (isCurrent) setContinuation({ status: "failed", reason });
        return;
      }
      if (!isCurrent) return;

      try {
        setContinuation({ status: "read", moves: readContinuation(jkf, cursor, ply) });
      } catch (e) {
        console.error("[position-search] 続きを辿れなかった", abs, e);
        setContinuation({ status: "failed", reason: "この局面から先を辿れませんでした" });
      }
    };

    const delay = cache.has(abs) ? null : window.setTimeout(() => void read(), READ_DEBOUNCE_MS);
    if (delay === null) void read();

    return () => {
      isCurrent = false;
      if (delay !== null) window.clearTimeout(delay);
    };
  }, [cache, target, ply]);

  usePrefetch(cache, prefetchAbs, target?.abs ?? null);

  return continuation;
}
