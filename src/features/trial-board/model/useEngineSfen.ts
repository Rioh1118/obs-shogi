import { useMemo } from "react";
import { useGamePosition } from "@/entities/game";
import { positionIssueOf } from "@/features/trial-board/lib/positionIssue";

/**
 * エンジンに読ませてよい盤の局面と、読ませない理由。
 *
 * 検討盤で変えた局面か、そこから指した局面が規則に反していれば、`sfen` は `null` で、
 * `refusal` が断りの1行目になる。棋譜盤の局面と、元の局面のままの検討盤の局面はそのまま渡す
 * （棋譜の局面を止める決まりは無い。trial-board.md の AC-T15）。
 * 検討と詰み探索の入口（`app/providers/gates`）と、検討ペインの理由の表示が同じ答えを読む。
 */
export function useEngineSfen(): { sfen: string | null; refusal: string | null } {
  const { currentSfen, changedInTrial } = useGamePosition();
  return useMemo(() => {
    if (!currentSfen || !changedInTrial) return { sfen: currentSfen, refusal: null };
    const refusal = positionIssueOf(currentSfen);
    return { sfen: refusal ? null : currentSfen, refusal };
  }, [currentSfen, changedInTrial]);
}
