import type { AnalysisResult, BookChoice, SetOptionValue } from "@/entities/engine";

declare const gameIdBrand: unique symbol;

/** Rust の対局の ID。`startGame`、`listGames`、対局のイベントが返した値だけを使用する */
export type GameId = string & { readonly [gameIdBrand]: true };

export type Side = "black" | "white";

/**
 * 対局者の設定。`name` は、UTF-8 のバイト数で Rust の `MAX_NAME_BYTES` まで指定できる。超える
 * 場合は、`startGame` が拒否する
 */
export type PlayerSpec =
  | {
      kind: "human";
      name: string;
    }
  | {
      kind: "engine";
      name: string;
      enginePath: string;
      /** エンジンの作業フォルダ。指定しない場合は、実行ファイルのフォルダ */
      workDir?: string | null;
      /** 利用者が指定したオプションの値。評価関数と定跡は含まない */
      options?: SetOptionValue[];
      /** 評価関数の絶対パス。ファイルとフォルダのどちらも指定できる */
      evalPath?: string | null;
      /** 使用する定跡。対局で使用するかどうかも `useInAnalysis` で指定する */
      book?: BookChoice | null;
      /** 相手の手番の間も、エンジンに探索させるかどうか */
      ponder?: boolean;
    };

/**
 * 1つの側の持ち時間。単位はミリ秒である。`byoyomiMs` は1手ごとの秒読みの時間、`incrementMs` は
 * 1手ごとに持ち時間に加算する時間である。`byoyomiMs` と `incrementMs` の両方を指定した設定は、
 * `startGame` が拒否する
 */
export type TimeLimit = {
  mainMs: number;
  byoyomiMs: number;
  incrementMs: number;
};

export type GameSettings = {
  black: PlayerSpec;
  white: PlayerSpec;
  blackTime: TimeLimit;
  whiteTime: TimeLimit;
  /** 棋譜の開始局面の SFEN。`startpos` は指定できない */
  startSfen: string;
  /** 棋譜の開始局面から、対局を開始する局面までの USI の指し手 */
  initialMoves?: string[];
  /** エンジンの時間切れを負けにするかどうか。指定しない場合は、負けにしない */
  enforceEngineTimeout?: boolean;
};

/**
 * 終局の理由。
 *
 * - `rule`: `endGameByRule` による終局、または手数が Rust の上限を超えた終局
 * - `aborted`: `abortGame` または `closeGame` による終局
 * - `rulingTimeout`: 裁定が上限の時間までに返らなかった終局
 */
export type GameOverReason =
  "resign" | "declareWin" | "timeout" | "engineFailure" | "rule" | "aborted" | "rulingTimeout";

export type GameResult = {
  /** 勝った側。勝敗がない場合は `null` */
  winner: Side | null;
  reason: GameOverReason;
  detail: string | null;
};

/**
 * 1つの側の時計。単位はミリ秒である。`mainMs` は、手番の開始時の残りの持ち時間である。動作している
 * 時計の残り時間は `RunningClock` から計算する。`byoyomiMs` は秒読みの設定の値で、減らない
 */
export type ClockView = {
  mainMs: number;
  byoyomiMs: number;
};

/**
 * 動作している時計。`mainZeroAt` は持ち時間が0になる時刻、`byoyomiZeroAt` は秒読みが0になる時刻で、
 * 単位は UNIX 時間のミリ秒である。表示だけに使用する。時間切れは Rust が判定する
 */
export type RunningClock = {
  side: Side;
  mainZeroAt: number;
  byoyomiZeroAt: number;
};

export type ClocksView = {
  black: ClockView;
  white: ClockView;
  /**
   * 動作している時計。裁定を待っている間と終局の後だけではなく、対局中も `null` になる場合がある
   */
  running: RunningClock | null;
};

/**
 * 対局の状態。`awaitingRuling` は、`continueGame` または `endGameByRule` の呼び出しを待っている
 * 状態である
 */
export type GamePhaseView =
  | { phase: "thinking"; side: Side }
  | { phase: "awaitingRuling"; lastMover: Side; usiMove: string }
  | { phase: "over"; result: GameResult };

export type GameSnapshot = {
  gameId: GameId;
  blackName: string;
  whiteName: string;
  phase: GamePhaseView;
  /** 棋譜の開始局面からの USI の指し手。裁定を待っている指し手は含まない */
  moves: string[];
  clocks: ClocksView;
};

/** Rust が発行する対局のイベント。`elapsedMs` は、指し手の消費時間（ミリ秒）である */
export type GameEvent =
  | { type: "turnChanged"; gameId: GameId; side: Side; clocks: ClocksView }
  | { type: "searchInfo"; gameId: GameId; side: Side; result: AnalysisResult }
  | {
      type: "moveDecided";
      gameId: GameId;
      side: Side;
      usiMove: string;
      elapsedMs: number;
      clocks: ClocksView;
    }
  | { type: "clockUpdated"; gameId: GameId; clocks: ClocksView }
  | { type: "over"; gameId: GameId; result: GameResult; clocks: ClocksView };
