import type { AnalysisCandidate } from "@/entities/engine";
import type {
  ClocksView,
  GameId,
  GameResult,
  GameSettings,
  Side,
} from "@/entities/game-session/api/rust-types";

/**
 * フロントの裁定で終局にした種別。
 *
 * Rust の結末（`GameResult.reason`）は詰み・千日手・最大手数などを全部 `rule` で返し、違いは説明の文字列だけ。
 * 何で終わったかは、こちらが送った裁定にしか残らない。記録の書き手が最後の手を選ぶのに読む。
 *
 * 初めの6つは `entities/game` の `GameOutcomeKind` と同じ値。裁定器が種別をそのまま入れるので、
 * あちらにだけ種別を足すと tsc が落ちる。
 */
export type RuledEnding =
  | "checkmate"
  | "stalemate"
  | "repetitionDraw"
  | "perpetualCheck"
  | "tryRule"
  | "maxMoves"
  /** 指し手列から局面を組めなかった（`entities/game` の `GameOutcomeFailure`） */
  | "unplayable"
  /** 判定が投げた */
  | "judgeFailed";

/** 手が決まった局面への裁定。`moveDecided` のたびに1つ返す */
export type GameRuling =
  /** 対局は続く。`continueGame` を呼ぶ */
  | { kind: "continue" }
  /**
   * 終局。`endGameByRule` を呼ぶ。
   *
   * `detail` は `over` の結末に載って返る説明で、文言は裁定を返す側が決める。
   */
  | { kind: "over"; ending: RuledEnding; winner: Side | null; detail: string };

/** 裁定に渡す、棋譜の開始局面からの進行。`entities/game` の `GameProgress` と同じ形 */
export type GameProgressView = {
  /** 棋譜の開始局面。`startpos` は受け付けない */
  startSfen: string;
  /** 棋譜の開始局面から現在までの USI 指し手。途中局面から始めた対局なら `initialMoves` も含む */
  usiMoves: readonly string[];
};

/**
 * 進行から裁定を返す実装。実体は `features/game-ruling` の `createRulingAdapter`。
 *
 * 判定は `entities/game` が持つが、あちらが `Side` をここから読むので、読み返すと
 * 互いを読み合う組ができて `src/__tests__/crossSliceImports.test.ts` が落ちる。
 * `AnalysisProvider` が盤の局面を prop で受けるのと同じ形で外から渡す。
 *
 * 判定の失敗に何を返すかは実装が決める。`judge` が投げたときだけ、
 * `GameSessionProvider` が裁定を返せるよう終局にする。
 */
export type RulingAdapter = {
  judge: (progress: GameProgressView) => GameRuling;
};

/** Rust が決めた1手と、その手に使った時間（ミリ秒） */
export type DecidedMove = {
  usiMove: string;
  elapsedMs: number;
  /**
   * この手を決めた探索で、最後に届いた読みの最善の候補（`rank` が最小のもの）。
   * 人の手と、読みが1つも届かないまま決まった手は `null`。
   * 評価値はエンジンの返したまま（指した側から見た値）
   */
  search: AnalysisCandidate | null;
};

/** Rust の `GameManager` に載った対局が `live` でも `over` でも持つ欄 */
type StartedGame = {
  gameId: GameId;
  blackName: string;
  whiteName: string;
  /** 棋譜の開始局面からの指し手。`continueGame` に渡す列と同じもの */
  usiMoves: readonly string[];
  /**
   * 対局が始まってから Rust が決めた手。`usiMoves` と違い、始める前の手（`initialMoves`）を含まない。
   *
   * 同一性は `usiMoves` と同じく、手が増えたときだけ変わる。
   */
  decidedMoves: readonly DecidedMove[];
  /**
   * 判定が投げた文言か、Rust が裁定を断った文言。`null` でなければ故障。
   *
   * 断りは呼び直しで直らない。列の検算で断られた対局は `RULING_TIMEOUT` で終局する。
   * 終局しても消さない。`over` の `detail` は判定が投げた中身も断りの文言も持たない。
   */
  rulingFailure: string | null;
};

/**
 * 画面へ渡す対局の姿。`game-event` を畳み込んだ結果で、Rust が問い合わせに返す
 * `GameSnapshot` とは別物。
 *
 * 対局がどの棋譜のものかは Rust 側に欄が無いので、こちらだけが持つ。
 */
export type GameSessionView =
  /**
   * 対局を持っていない。
   *
   * `eventsUnavailable` が `null` でなければ出来事の購読が張れていない。
   * 始めても裁定を返せないので、`startRefusal` が断る。
   */
  | { kind: "idle"; eventsUnavailable: string | null }
  /**
   * `startGame` がまだ解決していない。数十秒続くことがある（`api/tauri.ts` の `startGame`）。
   *
   * Rust に取り消すコマンドは無い。`closeSession` で手放しても、起動は解決まで走り、
   * 解決してから閉じる。
   */
  | { kind: "starting" }
  /** 対局中。手番と時計は Rust が決める */
  | (StartedGame & {
      kind: "live";
      /**
       * 人が指す側。Rust はエンジンが指す側の着手と投了を断るので、操作できるのはここだけ。
       */
      humanSides: readonly Side[];
      /** いま着手を待っている側。`clocks` が `null` の間は仮の値で、手番として読まない */
      toMove: Side;
      /**
       * 最初の `turnChanged` を畳み込むまで `null`。0 で埋めると時間切れ寸前の対局に見える。
       */
      clocks: ClocksView | null;
      /** 手が決まり、次の `turnChanged` か `over` を待っているか */
      awaitingRuling: boolean;
    })
  /**
   * 終局。`GameSessionProvider` が `closeGame` でエンジンを落とす。
   *
   * `engineClosed` が `false` の間は、次の対局が断られる（`isHeld`）。
   */
  | (StartedGame & {
      kind: "over";
      result: GameResult;
      /**
       * フロントの裁定で終局にしたなら、その種別。`result.reason` が `rule` のときだけ読む。
       *
       * `null` は裁定を送っていないこと。`rule` なのに `null` なら、Rust の手数の上限（`MAX_PLIES`）で終わった。
       * 裁定を送った後に Rust が別の理由（時間切れなど）で先に終局させると、欄は残るが `reason` はその理由になる
       */
      ruledEnding: RuledEnding | null;
      clocks: ClocksView;
      /** `closeGame` が通ったか */
      engineClosed: boolean;
      /**
       * `closeGame` が断られた理由。呼び直す者が居ないので、起きたままのプロセスを
       * 画面で知る手掛かりはこの欄だけ。
       */
      closeFailure: string | null;
    })
  /**
   * 始められなかった。Rust は起動に失敗した対局を`GameManager` に載せないので、閉じるものが無く、
   * このまま `start` をやり直せる。
   *
   * 設定の誤りと内部の取り落としが同じ形で届くので、原因を断言しない
   * （`api/tauri.ts` の `startGame`）。
   */
  | { kind: "failed"; message: string };

/** いま対局を始められない理由。`startRefusal` が返す */
export type StartRefusal =
  /** エンジンが残っている対局がある。始めると押した回数だけプロセスが増える */
  | "held"
  /** 出来事の購読が張れていない。始めても裁定を返せず、手が決まると「アプリの異常」で終局する */
  | "events-unavailable";

/** 対局を始めるときに渡すもの */
export type GameStartRequest = {
  /** Rust へ渡す対局者・持ち時間・開始局面 */
  settings: GameSettings;
};
