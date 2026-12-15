import { listRuleViolations as listOxshogiRuleViolations, type Square as OxSquare } from "oxshogi";

import { Color } from "./values";

type Square = { x: number; y: number };

/**
 * 局面のうち、将棋の規則に反している所。判定は oxshogi の `listRuleViolations` で、
 * ここは値を obs-shogi の綴り（手番は `Color`、升は `x`・`y`）へ写すだけ。
 */
export type RuleViolation =
  | { type: "emptyBoard" }
  | { type: "doublePawn"; color: Color; squares: Square[] }
  /** そこから一度も動けない升にいる駒 */
  | { type: "deadPiece"; square: Square }
  /** 手番でない側（`color`）の玉に、手番の側の利きが通っている */
  | { type: "checkIgnored"; color: Color; king: Square };

function squareOf(square: OxSquare): Square {
  return { x: square.file, y: square.rank };
}

/** 並びは oxshogi のもの。空の盤、二歩（先手から筋の順）、行き所の無い駒（筋・段の順）、王手の放置 */
export function listRuleViolations(sfen: string): RuleViolation[] {
  return listOxshogiRuleViolations(sfen).map((violation): RuleViolation => {
    switch (violation.type) {
      case "emptyBoard":
        return { type: "emptyBoard" };
      case "doublePawn":
        return {
          type: "doublePawn",
          color: violation.color === "black" ? Color.Black : Color.White,
          squares: violation.squares.map(squareOf),
        };
      case "deadPiece":
        return { type: "deadPiece", square: squareOf(violation.square) };
      case "checkIgnored":
        return {
          type: "checkIgnored",
          color: violation.color === "black" ? Color.Black : Color.White,
          king: squareOf(violation.king),
        };
    }
  });
}
