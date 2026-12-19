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

/**
 * 組んだ局面のうち、将棋の規則に反しているところを挙げる
 *
 * 挙げたものは断りとして見せるだけで、作成は押せるまま。研究のために規則から外れた局面を
 * 組むことがあり、詰将棋は玉が1枚しか無い。同じ理由で玉の枚数は挙げない。
 */

export const POSITION_ISSUE = {
  /** 同じ筋に同じ側の不成の歩が2枚以上 */
  NIFU: "NIFU",
  /** そこから一度も動けない升にいる（歩・香の最終段／桂の最終2段） */
  DEAD_END: "DEAD_END",
  /** 手番でない側の玉に、手番側の利きが通っている */
  CHECK_IGNORED: "CHECK_IGNORED",
  /** 盤に駒が1枚も無い */
  EMPTY_BOARD: "EMPTY_BOARD",
} as const;

export type PositionIssueKind = (typeof POSITION_ISSUE)[keyof typeof POSITION_ISSUE];

export type PositionIssue = {
  kind: PositionIssueKind;
  /** 断りの箇条書きに出す1行。それだけ読んで意味が通ること */
  message: string;
  /** 枠を付ける升。1つの断りが複数の升にかかることがある（二歩） */
  squares: Square[];
};

export type PositionInspection = {
  issues: PositionIssue[];
  /** `squareKey` の集合。升ごとに「枠を付けるか」を引くために持つ */
  illegalSquares: ReadonlySet<string>;
};

function describe(sq: Square): string {
  return coordsToShogiNotation(sq.x, sq.y) ?? `${sq.x},${sq.y}`;
}

/**
 * どれを反則とするかは oxshogi（`listRuleViolations`）が決める。ここは画面に出す文を組むだけ。
 */
function issueOf(state: JKFState, violation: RuleViolation): PositionIssue {
  switch (violation.type) {
    case "emptyBoard":
      return {
        kind: POSITION_ISSUE.EMPTY_BOARD,
        // 枠を付ける升は無い。盤が丸ごと空なので、示すべき升が選べない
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

export function inspectPosition(state: JKFState): PositionInspection {
  const issues = listRuleViolations(stateToSfen(state)).map((violation) =>
    issueOf(state, violation),
  );
  const illegalSquares = new Set(issues.flatMap((issue) => issue.squares.map(squareKey)));
  return { issues, illegalSquares };
}
