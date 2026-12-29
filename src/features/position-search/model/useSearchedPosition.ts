import { useMemo } from "react";
import { useGame } from "@/entities/game";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import type { PreviewData } from "@/entities/position/model/preview";

type SearchedPosition = {
  /** 検索する局面の SFEN。局面がない場合は `null` */
  queryKey: string | null;
  previewData: PreviewData | null;
};

/** 検索する局面を返す。`urlSfen` がない場合は、盤に表示している局面である。 */
export function useSearchedPosition(urlSfen: string | undefined): SearchedPosition {
  const { state, view } = useGame();
  const { cursor } = state;
  const { pieces, currentTurn, currentSfen } = view;
  const isKifuPosition = urlSfen === undefined && !view.trial;
  const queryKey = urlSfen ?? currentSfen ?? null;

  const previewData = useMemo(() => {
    if (!isKifuPosition) return queryKey ? buildPreviewDataFromSfen(queryKey) : null;
    if (!pieces || !cursor) return null;
    return { ...pieces, tesuu: cursor.tesuu, turn: currentTurn, nodeId: cursor.tesuuPointer };
  }, [isKifuPosition, queryKey, pieces, cursor, currentTurn]);

  return { queryKey, previewData };
}
