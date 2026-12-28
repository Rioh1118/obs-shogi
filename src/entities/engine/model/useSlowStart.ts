import { useEffect, useState } from "react";
import { SLOW_START_MS } from "@/entities/engine/lib/engineNotices";

/**
 * `starting` が真の状態が `SLOW_START_MS` を超えて継続した場合に真を返す。`starting` が偽になると
 * 偽に戻る
 */
export function useSlowStart(starting: boolean): boolean {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!starting) return;
    const timer = setTimeout(() => setSlow(true), SLOW_START_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [starting]);

  return slow;
}
