import type { AnalysisCandidate, AnalysisResult } from "@/entities/engine";
import type { ClocksView, GameId, GameResult, Side } from "@/entities/game-session/api/rust-types";
import type {
  DecidedMove,
  GameSessionView,
  GameStartRequest,
  RuledEnding,
} from "@/entities/game-session/model/types";

/**
 * 進行中の対局1局ぶんの記録。`GameSessionProvider` が1つだけ持ち、書き換えるのもそこだけ。
 *
 * 書き換えながら持つので、画面へ渡すときは `toView` を通す。
 */
export type Session = {
  /** `startGame` が解決するまで `null`。始められなかった対局は `null` のまま残る */
  gameId: GameId | null;
  startSfen: string;
  /** `continueGame` に渡す列そのもの。`startGame` に渡した `initialMoves` から始まる */
  usiMoves: string[];
  /** Rust が決めた手と、その手に使った時間。`usiMoves` と同じく `moveDecided` のときだけ作り直す */
  decidedMoves: DecidedMove[];
  blackName: string;
  whiteName: string;
  humanSides: Side[];
  toMove: Side;
  /**
   * 側ごとに、いま走っている探索で最後に届いた読みの最善の候補。手が決まると、その手に付けて空ける。
   * Rust は手番の側の、いまの探索の読みしか送らない（`engine/game/session.rs` の `on_search_info`）
   */
  latestSearch: Record<Side, AnalysisCandidate | null>;
  clocks: ClocksView | null;
  awaitingRuling: boolean;
  rulingFailure: string | null;
  /** 終局の裁定を送ったなら、その種別。`GameSessionView` の `over` の `ruledEnding` */
  ruledEnding: RuledEnding | null;
  /** 終局の結末と、その時の時計。`over` イベントが必ず両方を運ぶ */
  over: { result: GameResult; clocks: ClocksView } | null;
  startFailure: string | null;
  /**
   * `closeGame` が通ったか。
   *
   * 終局はエンジンを落とさないので、通るまで1局あたり最大2本が起きたままになる。
   */
  engineClosed: boolean;
  /** `closeGame` が断られた理由。押し直す人が居ないので、黙ると気づけない */
  closeFailure: string | null;
};

/** 読みの最善の候補（`rank` が最小のもの）。候補が無ければ `null` */
export function bestCandidateOf(result: AnalysisResult): AnalysisCandidate | null {
  let best: AnalysisCandidate | null = null;
  for (const candidate of result.candidates) {
    if (best === null || candidate.rank < best.rank) best = candidate;
  }
  return best;
}

export const IDLE: GameSessionView = { kind: "idle", eventsUnavailable: null };

/** 始めたばかりの対局を作る */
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
    // 最初の `turnChanged` が来るまでの仮の値。Rust は `start_game` が返る前にそれを出す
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

/** いま操作を送れる対局の識別子を返す。無ければ投げ、呼び出し側の `attempt` が断りの値にする */
export function requireGameId(session: Session | null): GameId {
  const gameId = session?.gameId;
  if (gameId == null) throw new Error("対局が走っていません");
  return gameId;
}

/**
 * エンジンが残っている対局か。真なら次の対局を始めない。
 *
 * 始められなかった対局は数えない。Rust は起動に失敗した対局を`GameManager` に載せないので、
 * 数えると設定を直してもやり直せなくなる。
 *
 * `closeGame` が通った終局も数えない。断る理由はエンジンが起きたままなことなので、
 * 通った後まで断ると、結末が残っている間ずっと次の対局を始められない。
 *
 * `closeGame` が断られた終局は数える。開始のダイアログが、始める前に `closeSession` で
 * 閉じ直すので、次の開始が再試行になる。
 */
export function isHeld(session: Session | null): boolean {
  if (session === null) return false;
  if (session.startFailure !== null) return false;
  return session.over === null || !session.engineClosed;
}

/**
 * 対局の記録を画面の姿へ写す。
 *
 * `startFailure` を `gameId === null` より先に見る。始められなかった対局は両方が真で、
 * 逆の順では `failed` にならず `starting` のまま残る。
 */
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
    // 写しを作らない。`clockUpdated` のたびに同一性が変わると、手が増えていないのに
    // 指し手列を読む側が起こされる。列は `moveDecided` が作り直すので中身は変わらない
    usiMoves: session.usiMoves,
    decidedMoves: session.decidedMoves,
    awaitingRuling: session.awaitingRuling,
    rulingFailure: session.rulingFailure,
  };
}
