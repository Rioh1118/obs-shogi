import { useContext } from "react";
import { MateSearchContext } from "@/entities/mate-search/model/context";
import type { MateSearchContextType } from "@/entities/mate-search/model/types";

/**
 * 詰み探索の状態と操作を返す。
 *
 * @throws {Error} `MateSearchProvider` の外で呼び出した場合
 */
export function useMateSearch(): MateSearchContextType {
  const ctx = useContext(MateSearchContext);
  if (!ctx) throw new Error("useMateSearch must be used within MateSearchProvider");
  return ctx;
}
