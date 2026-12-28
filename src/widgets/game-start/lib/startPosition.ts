import type { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

import {
  DEFAULT_GAME_RULES,
  judgeGameOutcome,
  lineUsiMoves,
  type GameOutcome,
} from "@/entities/game";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { reachedCursor } from "@/entities/kifu/lib/playerCursor";
import { readableCurrentMove, readableMove } from "@/entities/kifu/lib/readableMove";
import { ROOT_CURSOR, type CursorPath } from "@/entities/kifu/model/cursor";
import type { HandicapPreset } from "@/entities/kifu/model/handicap";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { turnText } from "@/shared/lib/turn";

/**
 * 対局を開始する局面。Rust に渡す `startSfen` と `initialMoves`、記録を開始する `startsFrom` は、同じ棋譜の同じ位置から
 * 作成する。一致しない場合は、最初の指し手から記録に失敗する。
 */
export type GameStart = {
  startSfen: string;
  initialMoves: string[];
  startsFrom: { jkf: JKFData; cursor: CursorPath };
};

export type StartProblem =
  | { kind: "ended"; reason: string }
  | { kind: "maxMoves"; plies: number; maxMoves: number }
  | { kind: "unreadable" };

export type StartResult = { ok: true; start: GameStart } | { ok: false; problem: StartProblem };

const OUTCOME_REASONS: Record<GameOutcome["kind"], string> = {
  checkmate: "詰み",
  stalemate: "手詰まり",
  repetitionDraw: "千日手",
  perpetualCheck: "連続王手の千日手",
  tryRule: "トライ",
  maxMoves: "最大手数",
};

export function startProblemMessage(problem: StartProblem): string {
  switch (problem.kind) {
    case "ended":
      return `この局面は終局しています（${problem.reason}）。ほかの局面に移るか、開始局面で「手合割」を選択してください`;
    case "maxMoves":
      return `開始局面が既に${problem.plies}手です。最大手数（${problem.maxMoves}手）に届いているので始められません。ほかの局面に移るか、開始局面で「手合割」を選択してください`;
    case "unreadable":
      return "この局面からは始められません（手順を読めません）。ほかの局面に移るか、開始局面で「手合割」を選択してください";
  }
}

function rootSfen(jkf: JKFData): string {
  return buildPlayer(jkf, ROOT_CURSOR).shogi.toSFENString(1);
}

function specialAt(player: KifuPlayer): string | null {
  const entry = player.currentStream[player.tesuu];
  return entry?.special !== undefined && entry.move === undefined ? readableMove(entry) : null;
}

/** 棋譜の `cursor` の局面から対局を開始する値を返す。終局の局面と、最大手数以上の局面は拒否する。 */
export function startFromCurrent(jkf: JKFData, cursor: CursorPath): StartResult {
  let player: KifuPlayer;
  let startSfen: string;
  try {
    player = buildPlayer(jkf, cursor);
    startSfen = rootSfen(jkf);
  } catch {
    return { ok: false, problem: { kind: "unreadable" } };
  }
  if (!reachedCursor(player, cursor)) return { ok: false, problem: { kind: "unreadable" } };

  const special = specialAt(player);
  if (special !== null) return { ok: false, problem: { kind: "ended", reason: special } };

  const initialMoves = lineUsiMoves(player);
  if (initialMoves === null) return { ok: false, problem: { kind: "unreadable" } };

  const { maxMoves } = DEFAULT_GAME_RULES;
  if (initialMoves.length >= maxMoves) {
    return { ok: false, problem: { kind: "maxMoves", plies: initialMoves.length, maxMoves } };
  }

  const judged = judgeGameOutcome({ startSfen, usiMoves: initialMoves }, DEFAULT_GAME_RULES);
  if (!judged.success) return { ok: false, problem: { kind: "unreadable" } };
  if (judged.data !== null) {
    return { ok: false, problem: { kind: "ended", reason: OUTCOME_REASONS[judged.data.kind] } };
  }

  return {
    ok: true,
    start: {
      startSfen,
      initialMoves,
      startsFrom: { jkf, cursor: { tesuu: cursor.tesuu, forkPointers: cursor.forkPointers } },
    },
  };
}

export function startFromHandicap(preset: HandicapPreset): GameStart {
  const jkf: JKFData = { header: {}, initial: { preset }, moves: [{}] };
  return { startSfen: rootSfen(jkf), initialMoves: [], startsFrom: { jkf, cursor: ROOT_CURSOR } };
}

/** 「今の局面」の説明の文を返す。`cursor` の局面を作成できない場合は `null` を返す。 */
export function currentPositionText(
  jkf: JKFData,
  cursor: CursorPath,
  fileName: string,
): string | null {
  let player: KifuPlayer;
  try {
    player = buildPlayer(jkf, cursor);
  } catch {
    return null;
  }
  const turn = turnText(player.shogi.turn);
  if (player.tesuu === 0) return `${fileName} の開始局面。${turn}。`;
  return `${fileName} の${player.tesuu}手目（${readableCurrentMove(player)}の後）。${turn}。初手からの${player.tesuu}手を新しい棋譜へ写します`;
}
