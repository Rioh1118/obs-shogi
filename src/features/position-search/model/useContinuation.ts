import { useEffect, useState } from "react";

import { cursorKey, type CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { cursorFromLite, type PositionHit } from "@/entities/search";
import { readContinuation } from "@/features/position-search/lib/readContinuation";
import type { KifuCache } from "@/features/position-search/model/kifuCache";

const READ_DEBOUNCE_MS = 150;

/** 続きの指し手の読み込みの状態 */
export type Continuation =
  | { status: "loading" }
  | { status: "failed"; reason: string }
  | { status: "read"; moves: string[] };

type ReadTarget = { abs: string; cursor: CursorPath; key: string };

function readTargetOf(hit: PositionHit, abs: string): ReadTarget {
  const cursor = cursorFromLite(hit.cursor);
  return { abs, cursor, key: `${abs}::${cursorKey(cursor)}` };
}

/**
 * `hit` の局面から先の指し手を、最大 `ply` 手読み込む。`hitAbs` は、`hit` の棋譜のパスである。
 *
 * `cache` にない棋譜は、`hit` が `READ_DEBOUNCE_MS` の間変わらない場合に読み込む。その前にアンマウントした場合は、
 * 読み込まない。
 */
export function useContinuation(
  cache: KifuCache,
  hit: PositionHit,
  hitAbs: string,
  ply: number,
): Continuation {
  const [continuation, setContinuation] = useState<Continuation>({ status: "loading" });

  const nextTarget = readTargetOf(hit, hitAbs);
  const [target, setTarget] = useState(nextTarget);
  if (nextTarget.key !== target.key) {
    setTarget(nextTarget);
    setContinuation({ status: "loading" });
  }

  useEffect(() => {
    const { abs, cursor } = target;
    let isCurrent = true;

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

  return continuation;
}
