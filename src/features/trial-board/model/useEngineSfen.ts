import { useMemo } from "react";
import { useGamePosition } from "@/entities/game";
import { positionIssueOf } from "../lib/positionIssue";

/**
 * エンジンに読ませてよい盤の局面と、読ませない理由。
 *
 * 検討盤の局面が規則に反していれば `sfen` は `null` で、`refusal` が断りの1行目になる。
 * 棋譜盤の局面はそのまま渡す（棋譜の局面を止める決まりは無い）。
 * 検討と詰み探索の入口（`app/providers/gates`）と、検討ペインの理由の表示が同じ答えを読む。
 */
export function useEngineSfen(): { sfen: string | null; refusal: string | null } {
  const { currentSfen, inTrial } = useGamePosition();
  return useMemo(() => {
    if (!currentSfen || !inTrial) return { sfen: currentSfen, refusal: null };
    const refusal = positionIssueOf(currentSfen);
    return { sfen: refusal ? null : currentSfen, refusal };
  }, [currentSfen, inTrial]);
}
