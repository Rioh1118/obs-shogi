import { listRuleViolations as listOxshogiRuleViolations } from "oxshogi";

import { colorOfOxColor, squareOfOxSquare } from "@/shared/lib/shogi/oxshogiValues";
import type { Color } from "@/shared/lib/shogi/values";

type Square = { x: number; y: number };

export type RuleViolation =
  | { type: "emptyBoard" }
  | { type: "doublePawn"; color: Color; squares: Square[] }
  /** 移動できる升がない位置の駒 */
  | { type: "deadPiece"; square: Square }
  /** 手番ではない側（`color`）の玉に、王手がかかっている */
  | { type: "checkIgnored"; color: Color; king: Square };

export function listRuleViolations(sfen: string): RuleViolation[] {
  return listOxshogiRuleViolations(sfen).map((violation): RuleViolation => {
    switch (violation.type) {
      case "emptyBoard":
        return { type: "emptyBoard" };
      case "doublePawn":
        return {
          type: "doublePawn",
          color: colorOfOxColor(violation.color),
          squares: violation.squares.map(squareOfOxSquare),
        };
      case "deadPiece":
        return { type: "deadPiece", square: squareOfOxSquare(violation.square) };
      case "checkIgnored":
        return {
          type: "checkIgnored",
          color: colorOfOxColor(violation.color),
          king: squareOfOxSquare(violation.king),
        };
    }
  });
}
