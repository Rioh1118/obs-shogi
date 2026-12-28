import { useCallback } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/** 盤の向きと、向きを反転する関数を返す。向きは URL の `pov` に保存して、履歴には追加しない。 */
export function useBoardOrientation() {
  const { params, updateParams } = useURLParams();

  const isGotePov = params.pov === "gote";

  const toggle = useCallback(() => {
    updateParams({ pov: isGotePov ? undefined : "gote" }, { replace: true });
  }, [isGotePov, updateParams]);

  return { isGotePov, toggle };
}
