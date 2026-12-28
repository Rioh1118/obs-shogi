import { listRuleViolations, type RuleViolation } from "@/shared/lib/shogi/ruleViolations";
import { turnSide } from "@/shared/lib/turn";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { coordsToShogiNotation } from "@/entities/position/lib/boardCoords";
import { toKan } from "@/entities/position/lib/toKan";
import {
  pieceAt,
  squareKey,
  stateToSfen,
  type Square,
} from "@/entities/position/lib/positionDraft";

export const POSITION_ISSUE = {
  NIFU: "NIFU",
  DEAD_END: "DEAD_END",
  CHECK_IGNORED: "CHECK_IGNORED",
  EMPTY_BOARD: "EMPTY_BOARD",
} as const;

export type PositionIssueKind = (typeof POSITION_ISSUE)[keyof typeof POSITION_ISSUE];

/**
 * 局面が将棋の規則に反する箇所。`message` は利用者に表示する文で、`squares` は強調して表示する
 * 升である。盤に駒がない場合の `squares` は空になる。
 */
export type PositionIssue = {
  kind: PositionIssueKind;
  message: string;
  squares: Square[];
};

/** 局面の検査の結果。`illegalSquares` は、全部の指摘の升を `squareKey` の値にした集合である */
export type PositionInspection = {
  issues: PositionIssue[];
  illegalSquares: ReadonlySet<string>;
};

function describe(sq: Square): string {
  return coordsToShogiNotation(sq.x, sq.y) ?? `${sq.x},${sq.y}`;
}

function issueOf(state: JKFState, violation: RuleViolation): PositionIssue {
  switch (violation.type) {
    case "emptyBoard":
      return {
        kind: POSITION_ISSUE.EMPTY_BOARD,
        message: "盤に駒が1枚もありません",
        squares: [],
      };
    case "doublePawn": {
      const file = violation.squares[0].x;
      return {
        kind: POSITION_ISSUE.NIFU,
        message: `二歩：${file}筋に${turnSide(violation.color)}の歩が${violation.squares.length}枚あります`,
        squares: violation.squares,
      };
    }
    case "deadPiece": {
      const piece = pieceAt(state, violation.square);
      if (piece === null)
        throw new Error(`行き所の無い駒の升 ${squareKey(violation.square)} に駒が無い`);
      return {
        kind: POSITION_ISSUE.DEAD_END,
        message: `行き所のない駒：${describe(violation.square)}の${turnSide(piece.color)}の${toKan(piece.kind)}は、この先どこへも動けません`,
        squares: [violation.square],
      };
    }
    case "checkIgnored":
      return {
        kind: POSITION_ISSUE.CHECK_IGNORED,
        message: `王手放置：${turnSide(violation.color)}の玉が取られる形で、${turnSide(state.color)}の手番になっています`,
        squares: [violation.king],
      };
  }
}

/**
 * 局面が将棋の規則に反する箇所を返す。玉の枚数は検査しない。指摘がある局面も、棋譜の開始局面として
 * 使用できる。
 */
export function inspectPosition(state: JKFState): PositionInspection {
  const issues = listRuleViolations(stateToSfen(state)).map((violation) =>
    issueOf(state, violation),
  );
  const illegalSquares = new Set(issues.flatMap((issue) => issue.squares.map(squareKey)));
  return { issues, illegalSquares };
}
