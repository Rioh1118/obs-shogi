import type { AnalysisCandidate, AnalysisResult } from "@/entities/engine";
import type { ClocksView, GameId, GameResult, Side } from "@/entities/game-session/api/rust-types";
import type {
  DecidedMove,
  GameSessionView,
  GameStartRequest,
  RuledEnding,
} from "@/entities/game-session/model/types";

export type Session = {
  gameId: GameId | null;
  startSfen: string;
  usiMoves: string[];
  decidedMoves: DecidedMove[];
  blackName: string;
  whiteName: string;
  humanSides: Side[];
  toMove: Side;
  latestSearch: Record<Side, AnalysisCandidate | null>;
  clocks: ClocksView | null;
  awaitingRuling: boolean;
  rulingFailure: string | null;
  ruledEnding: RuledEnding | null;
  over: { result: GameResult; clocks: ClocksView } | null;
  startFailure: string | null;
  engineClosed: boolean;
  closeFailure: string | null;
};

export function bestCandidateOf(result: AnalysisResult): AnalysisCandidate | null {
  let best: AnalysisCandidate | null = null;
  for (const candidate of result.candidates) {
    if (best === null || candidate.rank < best.rank) best = candidate;
  }
  return best;
}

export const IDLE: GameSessionView = { kind: "idle", eventsUnavailable: null };

export function createSession(request: GameStartRequest): Session {
  return {
    gameId: null,
    startSfen: request.settings.startSfen,
    usiMoves: [...(request.settings.initialMoves ?? [])],
    decidedMoves: [],
    blackName: request.settings.black.name,
    whiteName: request.settings.white.name,
    humanSides: (["black", "white"] as const).filter(
      (side) => request.settings[side].kind === "human",
    ),
    toMove: "black",
    latestSearch: { black: null, white: null },
    clocks: null,
    awaitingRuling: false,
    rulingFailure: null,
    ruledEnding: null,
    over: null,
    startFailure: null,
    engineClosed: false,
    closeFailure: null,
  };
}

export function requireGameId(session: Session | null): GameId {
  const gameId = session?.gameId;
  if (gameId == null) throw new Error("対局が走っていません");
  return gameId;
}

export function isHeld(session: Session | null): boolean {
  if (session === null) return false;
  if (session.startFailure !== null) return false;
  return session.over === null || !session.engineClosed;
}

export function toView(session: Session | null, eventsUnavailable: string | null): GameSessionView {
  if (session === null) {
    return eventsUnavailable === null ? IDLE : { kind: "idle", eventsUnavailable };
  }

  if (session.startFailure !== null) {
    return { kind: "failed", message: session.startFailure };
  }
  if (session.gameId === null) {
    return { kind: "starting" };
  }
  if (session.over !== null) {
    return {
      kind: "over",
      gameId: session.gameId,
      blackName: session.blackName,
      whiteName: session.whiteName,
      result: session.over.result,
      ruledEnding: session.ruledEnding,
      clocks: session.over.clocks,
      usiMoves: session.usiMoves,
      decidedMoves: session.decidedMoves,
      rulingFailure: session.rulingFailure,
      engineClosed: session.engineClosed,
      closeFailure: session.closeFailure,
    };
  }
  return {
    kind: "live",
    gameId: session.gameId,
    blackName: session.blackName,
    whiteName: session.whiteName,
    humanSides: session.humanSides,
    toMove: session.toMove,
    clocks: session.clocks,
    usiMoves: session.usiMoves,
    decidedMoves: session.decidedMoves,
    awaitingRuling: session.awaitingRuling,
    rulingFailure: session.rulingFailure,
  };
}
