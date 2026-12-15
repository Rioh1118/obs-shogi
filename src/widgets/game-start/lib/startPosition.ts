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
 * 対局を始める局面。Rust へ渡す局面（`startSfen` と `initialMoves`）と、記録の書き手が書き始める
 * 棋譜（`startsFrom`）を、同じ棋譜と同じカーソルから組む。
 *
 * 2つが食い違うと、最初の手から記録に失敗する（`RecordTarget` の doc）。
 */
export type GameStart = {
  startSfen: string;
  initialMoves: string[];
  startsFrom: { jkf: JKFData; cursor: CursorPath };
};

/** 始められない局面。文言は {@link startProblemMessage} */
export type StartProblem =
  /** 終局している。`reason` は画面の語（「詰み」「投了」など） */
  | { kind: "ended"; reason: string }
  /** 棋譜の開始局面からの手数が最大手数に届いている */
  | { kind: "maxMoves"; plies: number; maxMoves: number }
  /** 局面を組めないか、手を USI に綴れない */
  | { kind: "unreadable" };

export type StartResult = { ok: true; start: GameStart } | { ok: false; problem: StartProblem };

/** 判定器の終局の種別の、画面の語 */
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

/** 棋譜の開始局面の SFEN。Rust は `startpos` を受けないので、平手でも SFEN で渡す */
function rootSfen(jkf: JKFData): string {
  return buildPlayer(jkf, ROOT_CURSOR).shogi.toSFENString(1);
}

/** カーソルが特殊な手（投了・中断など）の上にあれば、その手 */
function specialAt(player: KifuPlayer): string | null {
  const entry = player.currentStream[player.tesuu];
  return entry?.special !== undefined && entry.move === undefined ? readableMove(entry) : null;
}

/**
 * 開いている棋譜の、いま選んでいる手順の上の1点から始める。
 *
 * 断るのは、終局している局面（終局の手の上、詰み・手詰まり・千日手）と、棋譜の開始局面からの手数が
 * 最大手数（第1は既定の 1000 で固定）に届いている局面。
 */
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

/** 手合割の初期局面から始める。手の無い棋譜と開始局面のカーソルを書き手へ渡す */
export function startFromHandicap(preset: HandicapPreset): GameStart {
  const jkf: JKFData = { header: {}, initial: { preset }, moves: [{}] };
  return { startSfen: rootSfen(jkf), initialMoves: [], startsFrom: { jkf, cursor: ROOT_CURSOR } };
}

/**
 * 「今の局面」の下に出す説明。
 *
 * 例「角換わり研究.kif の30手目（☖２二銀の後）。先手番。初手からの30手を新しい棋譜へ写します」。
 * 0手目は「開始局面」と書き、写す手が無いので最後の文を出さない。
 */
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
