import { useContext } from "react";

import { PositionSearchContext } from "@/entities/search/model/context";
import type { PositionSearchContextType } from "@/entities/search/model/types";

/**
 * 索引と検索の状態と操作を返す。
 *
 * @throws {Error} `PositionSearchProvider` の外で呼び出した場合
 */
export function usePositionSearch(): PositionSearchContextType {
  const context = useContext(PositionSearchContext);
  if (!context) throw new Error("usePositionSearch must be used within PositionSearchProvider");
  return context;
}
