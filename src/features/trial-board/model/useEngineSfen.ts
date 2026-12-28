import { useMemo } from "react";
import { useGamePosition } from "@/entities/game";
import { positionIssueOf } from "@/features/trial-board/lib/positionIssue";

/**
 * エンジンに送る、盤の現在の局面を返す。
 *
 * 検討盤で変更した局面がエンジンに送れない場合は、`sfen` を `null` にして、`refusal` に理由の文を設定する。盤に局面がない場合は、両方が `null` である。
 */
export function useEngineSfen(): { sfen: string | null; refusal: string | null } {
  const { currentSfen, changedInTrial } = useGamePosition();
  return useMemo(() => {
    if (!currentSfen || !changedInTrial) return { sfen: currentSfen, refusal: null };
    const refusal = positionIssueOf(currentSfen);
    return { sfen: refusal ? null : currentSfen, refusal };
  }, [currentSfen, changedInTrial]);
}
