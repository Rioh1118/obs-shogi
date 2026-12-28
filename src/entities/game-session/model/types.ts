import type { AnalysisCandidate } from "@/entities/engine";
import type {
  ClocksView,
  GameId,
  GameResult,
  GameSettings,
  Side,
} from "@/entities/game-session/api/rust-types";

/**
 * フロントエンドの裁定で終局にした理由。`unplayable` は、指し手を局面に適用できなかったことを示す。
 * `judgeFailed` は、`judge` が例外を発生させたことを示す
 */
export type RuledEnding =
  | "checkmate"
  | "stalemate"
  | "repetitionDraw"
  | "perpetualCheck"
  | "tryRule"
  | "maxMoves"
  | "unplayable"
  | "judgeFailed";

/**
 * 決定した指し手の裁定。`continue` は対局の続行を示す。`winner` の `null` は、勝敗がないことを
 * 示す。`detail` は、終局の結果の説明になる
 */
export type GameRuling =
  { kind: "continue" } | { kind: "over"; ending: RuledEnding; winner: Side | null; detail: string };

export type GameProgressView = {
  /** 棋譜の開始局面の SFEN。`startpos` は使用しない */
  startSfen: string;
  /** 棋譜の開始局面からの全部の USI の指し手。対局を開始する前の指し手を含む */
  usiMoves: readonly string[];
};

/** 対局の続行または終局を判定する処理。`judge` が例外を発生させた場合は、勝敗なしの終局になる */
export type RulingAdapter = {
  judge: (progress: GameProgressView) => GameRuling;
};

/** Rust が決定した指し手。`elapsedMs` は消費時間（ミリ秒）である */
export type DecidedMove = {
  usiMove: string;
  elapsedMs: number;
  /**
   * エンジンが指し手を決定した探索の、最善の候補手。評価値は、指した側の値である。人の指し手と、
   * 候補手が届かなかった指し手では `null`
   */
  search: AnalysisCandidate | null;
};

type StartedGame = {
  gameId: GameId;
  blackName: string;
  whiteName: string;
  usiMoves: readonly string[];
  /** 対局を開始した後に決定した指し手。`usiMoves` と異なり、対局を開始する前の指し手を含まない */
  decidedMoves: readonly DecidedMove[];
  /** 裁定の失敗の理由。失敗していない場合は `null`。終局した後も残る */
  rulingFailure: string | null;
};

/**
 * 対局の状態。
 *
 * - `idle`: 対局がない。`eventsUnavailable` は、対局のイベントをリッスンできなかった理由である
 * - `starting`: 対局の開始を待っている
 * - `live`: 対局中
 * - `over`: 終局
 * - `failed`: 対局の開始に失敗した。`start` をもう一度呼び出せる
 */
export type GameSessionView =
  | { kind: "idle"; eventsUnavailable: string | null }
  | { kind: "starting" }
  | (StartedGame & {
      kind: "live";
      /** 対局者が人の側 */
      humanSides: readonly Side[];
      /** 手番の側。`clocks` が `null` の間は、正しい手番とは限らない */
      toMove: Side;
      /** 時計の値。最初の `turnChanged` のイベントが届くまで `null` */
      clocks: ClocksView | null;
      /** 指し手が決定して、裁定の処理を待っている間は真 */
      awaitingRuling: boolean;
    })
  | (StartedGame & {
      kind: "over";
      result: GameResult;
      /**
       * フロントエンドの裁定の、終局の理由。`result.reason` が `rule` の場合だけ使用する。`rule` で
       * `null` の場合は、手数が Rust の上限を超えた終局である
       */
      ruledEnding: RuledEnding | null;
      clocks: ClocksView;
      /** 対局のエンジンの使用を終了した場合は真。偽の間は、次の対局を開始できない */
      engineClosed: boolean;
      /** エンジンの使用を終了できなかった理由。失敗していない場合は `null` */
      closeFailure: string | null;
    })
  | { kind: "failed"; message: string };

/**
 * 対局を開始できない理由。`held` は、終了していない対局があることを示す。`events-unavailable` は、
 * 対局のイベントをリッスンできなかったことを示す
 */
export type StartRefusal = "held" | "events-unavailable";

export type GameStartRequest = {
  settings: GameSettings;
};
