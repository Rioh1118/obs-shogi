import { isValidSFEN, judgeJishogiDeclaration, type JishogiDeclarationRule } from "oxshogi";

import type { Side } from "@/entities/game-session";
import { Err, Ok, type Result } from "@/shared/lib/result";
import type { JishogiRule } from "@/entities/game/lib/gameRules";

export type DeclarationJudgment = "win" | "lose" | "draw" | "unavailable";

export type DeclarationFailure = { code: "unplayable_sfen"; sfen: string };

function declarationRuleOf(rule: JishogiRule): JishogiDeclarationRule | null {
  switch (rule) {
    case "general24":
      return "general24";
    case "general27":
      return "general27";
    case "none":
    case "try":
      return null;
  }
}

export function judgeDeclaration(
  sfen: string,
  side: Side,
  rule: JishogiRule,
): Result<DeclarationJudgment, DeclarationFailure> {
  const declarationRule = declarationRuleOf(rule);
  if (declarationRule === null) return Ok("unavailable");

  if (!isValidSFEN(sfen)) return Err({ code: "unplayable_sfen", sfen });

  return Ok(judgeJishogiDeclaration(declarationRule, sfen, side));
}
