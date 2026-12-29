import { useCallback, useMemo, useState } from "react";
import type { PositionHit } from "@/entities/search";
import { hitKey } from "@/features/position-search/lib/hitKey";
import type { RefusalReason } from "@/features/position-search/lib/hitRefusals";

type Selection = {
  queryKey: string | null;
  /** 利用者が選択したヒット。選択していない場合は `null` */
  hit: PositionHit | null;
  refused: { key: string; reason: RefusalReason } | null;
  /** 直前に選択を移動した向き */
  direction: 1 | -1;
};

const nothingSelected = (queryKey: string | null): Selection => ({
  queryKey,
  hit: null,
  refused: null,
  direction: 1,
});

/**
 * 一覧で選択しているヒットを返す。
 *
 * 選択していない場合と、選択したヒットが `hits` にない場合は、先頭のヒットを選択する。
 * 検索する局面が別の局面に変わると、選択と、開けなかった理由を破棄する。
 */
export function useHitSelection(hits: PositionHit[], queryKey: string | null) {
  const [selection, setSelection] = useState(() => nothingSelected(queryKey));
  if (queryKey !== null && queryKey !== selection.queryKey) {
    setSelection(nothingSelected(queryKey));
  }

  const { hit: selectedHit, refused, direction } = selection;
  const activeIndex = useMemo(
    () => (selectedHit === null ? 0 : Math.max(0, hits.indexOf(selectedHit))),
    [hits, selectedHit],
  );
  const activeHit: PositionHit | null = hits[activeIndex] ?? null;

  const selectIndex = useCallback(
    (next: number) => {
      setSelection((prev) => ({
        ...prev,
        hit: hits[next] ?? null,
        direction: next === activeIndex ? prev.direction : next > activeIndex ? 1 : -1,
      }));
    },
    [hits, activeIndex],
  );

  /** 端では停止する */
  const step = (delta: 1 | -1) => {
    selectIndex(Math.max(0, Math.min(hits.length - 1, activeIndex + delta)));
  };

  /** ヒットを選択して、開けなかった理由を記録する */
  const refuse = useCallback((hit: PositionHit, reason: RefusalReason) => {
    setSelection((prev) => ({ ...prev, hit, refused: { key: hitKey(hit), reason } }));
  }, []);

  return {
    activeIndex,
    activeHit,
    /** 次に選択する可能性が高いヒット */
    nextHit: hits[activeIndex + direction] ?? null,
    /** 選択しているヒットを開けなかった理由 */
    refusal: activeHit && refused?.key === hitKey(activeHit) ? refused.reason : null,
    selectIndex,
    step,
    refuse,
  };
}
