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

  /**
   * 次に選ばれそうな行の棋譜の絶対パス。直前の移動方向へ1つ先の行を指す。
   *
   * 先に読んでおくためだけに使うので、ヒットそのものは受け取らない。受け取ると
   * 先読みした行の続きも組んでおく処理を足せてしまい、画面に出ているのは
   * `activeHit` の続きなのに、別の局面の続きが混ざる形が作れる。
   */
  prefetchAbsPath: string | null;

  resolveAbsPath: (hit: PositionHit) => string | null;
  /** 続きを何手ぶん読むか */
  ply: number;
};

/** 1回の読みに要るもの（どのファイルの、どの局面か）と、その同一性の鍵 */
type ReadTarget = { abs: string; cursor: CursorPath; key: string };

/**
 * 選択が止まるまで読みに行かない時間（ms）。
 *
 * 一覧は矢印で降りられる。押しっぱなしは macOS の最速設定で 30 回/秒に達する
 * （`KeyRepeat` の下限 2 × 15ms。既定の 6 なら 11 回/秒）ので、打鍵ごとに読むと
 * ファイル全文の転送と全文パースがその回数ぶん IPC を占める。
 * 通り過ぎた行の中身は誰も見ないので、止まったときだけ読めばよい。
 *
 * 読み込み済みか読んでいる最中なら待たない。その場合 IPC は増えず、
 * 待つ理由が無い。先読み（下の `PREFETCH_DELAY_MS`）が効くのはここ。
 */
const READ_DEBOUNCE_MS = 150;

/**
 * 次に選ばれそうな1行を先に読むまでの時間（ms）。
 *
 * 選んでいる行の読みより後に置く。同時に走らせると、利用者が待っている読みと
 * 誰も待っていない読みが同じ IPC を取り合う。
 *
 * 先読みが当たると、次の矢印は待ち時間ごと消える（読み込み済みなら待たない）。
 * 外れても捨てるのは1本ぶんの読みで、抱えている量の上限は変わらない。
 */
const PREFETCH_DELAY_MS = 300;

export default function PositionSearchContinuation({
  activeHit,
  prefetchAbsPath,
  resolveAbsPath,
  ply,
}: Props) {
  const [moves, setMoves] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  /** 棋譜を読めなかった理由。読めなかったことを「（続きなし）」と分けて出す */
  const [failure, setFailure] = useState<string | null>(null);

  const kifuCacheRef = useRef(new KifuCache());
  const seqRef = useRef(0);

  const targetRef = useRef<ReadTarget | null>(null);

  /**
   * 選んでいる行の読みの行き先。鍵が前と同じなら、前に作った object をそのまま返す。
   *
   * `resolveAbsPath` は `filePathById` を閉じ込めていて、チャンクが新しい
   * fileId を1つでも運んでくると同一性が壊れる（`entities/search/model/reducer.ts`
   * の `mergeFiles`）。Rust はほぼ全チャンクに `files` を付けて emit するので、
   * 素直に組むと選択が動いていないのに下の effect がチャンクごとに走り、
   * 右ペインが「読み込み中…」へ差し替わって検索が終わるまで点滅し続ける。
   *
   * 鍵は `abs` と `cursorKey` の組なので、鍵が同じなら中身も同じ。引けなかった
   * パスが後から索引に入ると `abs` が変わるので鍵も変わり、読み直される。
   */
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
    // 世代は行き先の有無より先に進める。行き先が消えたときに世代を据え置くと、
    // 飛んでいる読みの `mySeq` が有効なまま残り、解決したときに、もう選ばれて
    // いない行の続きが書き戻される。検索をやり直して0件になった場面では、
    // 前の検索で選んでいた行の続きが「読み込み中」ですらない顔で残る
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

        // 捨てると決まった選択は、ここから先へ進めない。読みと解析は
        // ファイル単位で共有されるので途中で止めても得は無いが、この先は
        // 選んだ1行のためだけの仕事（`buildPlayer` 以降）で、誰も見ない
        if (seqRef.current !== mySeq) return;

        try {
          setMoves(readContinuation(jkf, cursor, ply));
          setLoading(false);
        } catch (e) {
          // 棋譜は読めている。再生器の断りは英文や手数の話で、画面に出しても次の手が無い
          console.error("[position-search] 続きを辿れなかった", abs, e);
          fail("この局面から先を辿れませんでした");
        }
      })();
    };

    // もう読んである（か、読んでいる最中）なら待たない。`read_file` は増えない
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
      // 誰も待っていない読みなので、失敗しても画面には出さない。出す先は
      // 選んでいる行の続きだけで、そこはこの棋譜ではない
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
