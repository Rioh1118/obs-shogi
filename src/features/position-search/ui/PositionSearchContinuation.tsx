import { useEffect, useMemo, useRef, useState } from "react";
import "@/features/position-search/ui/PositionSearchContinuation.scss";

import { cursorFromLite } from "@/entities/search";
import type { PositionHit } from "@/entities/search";
import { cursorKey, type CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";

import { KifuCache } from "@/features/position-search/model/kifuCache";
import { readContinuation } from "@/features/position-search/lib/readContinuation";

type Props = {
  activeHit: PositionHit | null;

  prefetchAbsPath: string | null;

  resolveAbsPath: (hit: PositionHit) => string | null;
  ply: number;
};

type ReadTarget = { abs: string; cursor: CursorPath; key: string };

// macOS の設定で最短のキーの繰り返しの間隔は30ミリ秒（15ミリ秒の2倍）なので、押し続けている間は読み込まない。
const READ_DEBOUNCE_MS = 150;

const PREFETCH_DELAY_MS = 300;

export default function PositionSearchContinuation({
  activeHit,
  prefetchAbsPath,
  resolveAbsPath,
  ply,
}: Props) {
  const [moves, setMoves] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const kifuCacheRef = useRef(new KifuCache());
  const seqRef = useRef(0);

  const targetRef = useRef<ReadTarget | null>(null);

  const target = useMemo<ReadTarget | null>(() => {
    const next = ((): ReadTarget | null => {
      if (!activeHit) return null;
      const abs = resolveAbsPath(activeHit);
      if (!abs) return null;

      const cursor = cursorFromLite(activeHit.cursor);
      return { abs, cursor, key: `${abs}::${cursorKey(cursor)}` };
    })();

    const prev = targetRef.current;
    if (prev && next && prev.key === next.key) return prev;

    targetRef.current = next;
    return next;
  }, [activeHit, resolveAbsPath]);

  useEffect(() => {
    const mySeq = ++seqRef.current;

    if (!target) {
      setMoves(null);
      setFailure(null);
      setLoading(false);
      return;
    }
    const { abs, cursor } = target;

    setFailure(null);
    setLoading(true);

    const cache = kifuCacheRef.current;

    const run = () => {
      void (async () => {
        const fail = (text: string) => {
          setMoves(null);
          setFailure(text);
          setLoading(false);
        };

        let jkf: JKFData;
        try {
          ({ jkf } = await cache.load(abs));
        } catch (e) {
          if (seqRef.current === mySeq) fail(e instanceof Error ? e.message : String(e));
          return;
        }

        if (seqRef.current !== mySeq) return;

        try {
          setMoves(readContinuation(jkf, cursor, ply));
          setLoading(false);
        } catch (e) {
          console.error("[position-search] 続きを辿れなかった", abs, e);
          fail("この局面から先を辿れませんでした");
        }
      })();
    };

    if (cache.has(abs)) {
      run();
      return;
    }

    const timer = window.setTimeout(run, READ_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [target, ply]);

  useEffect(() => {
    if (!prefetchAbsPath || prefetchAbsPath === target?.abs) return;

    const cache = kifuCacheRef.current;
    if (cache.has(prefetchAbsPath)) return;

    const timer = window.setTimeout(() => {
      void cache.load(prefetchAbsPath).catch(() => {});
    }, PREFETCH_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [prefetchAbsPath, target?.abs]);

  return (
    <section className="pos-search-cont" aria-label={`続き${ply}手`}>
      <h3 className="pos-search-cont__head">続き（{ply}手）</h3>

      {loading ? (
        <div className="pos-search-cont__body is-muted">読み込み中…</div>
      ) : failure !== null ? (
        <div className="pos-search-cont__body is-muted">{failure}</div>
      ) : !moves || moves.length === 0 ? (
        <div className="pos-search-cont__body is-muted">（続きなし）</div>
      ) : (
        <div className="pos-search-cont__body">
          {moves.map((m, i) => (
            <span key={`${m}-${i}`}>{m}</span>
          ))}
        </div>
      )}
    </section>
  );
}
