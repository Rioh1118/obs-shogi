// `npm run wire:types` が Rust の宣言から生成する。手作業で変更しない。
// 説明の `None` は `null` を示す。列挙型の値ごとの説明は、Rust の宣言にある。

export const EVT_ANALYSIS_COMPLETE = "analysis-complete";
export const EVT_ANALYSIS_UPDATE = "analysis-update";
export const EVT_ENGINE_ANSWERED = "engine-answered";
export const EVT_ENGINE_EXITED = "engine-exited";
export const EVT_ENGINE_UNRESPONSIVE = "engine-unresponsive";
export const EVT_GAME = "game-event";
export const EVT_INDEX_PROGRESS = "position-index-progress";
export const EVT_INDEX_STATE = "position-index-state";
export const EVT_INDEX_WARN = "position-index-warn";
export const EVT_MATE_SEARCH_ENGINE_ENDED = "mate-search-engine-ended";
export const EVT_MATE_SEARCH_FINISHED = "mate-search-finished";
export const EVT_MATE_SEARCH_UPDATE = "mate-search-update";
export const EVT_SEARCH_BEGIN = "position-search-begin";
export const EVT_SEARCH_CHUNK = "position-search-chunk";
export const EVT_SEARCH_END = "position-search-end";
export const EVT_SEARCH_ERROR = "position-search-error";
export const EVT_WORKSPACE_CHANGED = "workspace-changed";
export const EVT_WORKSPACE_WATCH_CHANGED = "workspace-watch-changed";
export const MAX_NAME_BYTES = 128;
export const MAX_TIME_MS = 86400000;

/**
 * 1つの候補手。各フィールドは、同じ `rank` の `info` の行が最後に返した値である
 */
export type AnalysisCandidate = {
  /**
   * `multipv` の番号。`multipv` がない行は 1 になる
   */
  rank: number;
  first_move?: string | null;
  pv_line: Array<string>;
  evaluation?: Evaluation | null;
  depth?: number | null;
  nodes?: number | null;
  time_ms?: number | null;
  /**
   * 定跡の指し手であるかどうか。`pv` がある最後の行が `nodes 0` であった場合に真になる
   */
  from_book?: boolean;
};

/**
 * 1回の探索の結果。`candidates` は `rank` の昇順である
 */
export type AnalysisResult = {
  candidates: Array<AnalysisCandidate>;
  /**
   * `checkmate` の行の詰み手順。`score mate` の候補手は含まない
   */
  mate_sequence?: Array<string> | null;
};

/**
 * 検討の途中経過のイベント。前の検討のイベントが、次の検討を開始した後に届く場合があるので、受信側が
 * `session_id` を照合する
 */
export type AnalysisUpdate = { sessionId: string; result: AnalysisResult };

/**
 * 検討のプリセットで選択した定跡の絶対パスと、検討で使用するかどうか
 */
export type BookChoice = { path: string; useInAnalysis: boolean };

/**
 * 定跡の操作の失敗。Tauri コマンドの `Err` としてフロントエンドに渡す。
 *
 * `message` は画面に表示する日本語の文で、利用者が次に実行する操作で文を終了する。
 */
export type BookError = { code: BookErrorCode; message: string; path: string | null };

/**
 * 定跡の操作の失敗の種類。フロントエンドは、文ではなく、この値で処理を分岐する。
 */
export type BookErrorCode =
  | "not_found"
  | "permission_denied"
  | "invalid_type"
  | "invalid_path"
  | "unknown_extension"
  | "unsupported_format"
  | "invalid_content"
  | "too_large"
  | "invalid_handle"
  | "invalid_sfen"
  | "io"
  | "unknown";

/**
 * 拡張子で判定する定跡のファイルの形式。開けない形式を含む。
 */
export type BookFormat = "yaneuraouDb" | "aperyBin" | "shogiGuiSbk" | "yaneuraouYbb";

export type BookHandleInput = { handle: number };

/**
 * 開いている定跡の情報。
 */
export type BookInfo = {
  handle: number;
  /**
   * シンボリックリンクを解決した絶対パス
   */
  path: string;
  format: BookFormat;
  /**
   * 検索できる局面の数。手数だけが異なる局面は1つに数える。`.db` の `# NOE:` の値ではない。
   *
   * 数を取得できない形式の場合は `None` である。0 は、局面がないことを示す
   */
  positionCount: number | null;
  /**
   * 読み取れなかったフィールドの数。数を取得できない形式の場合は `None` である。
   *
   * 1以上の場合は、指し手の値の `None` が、定跡に値がないことを示すとは限らない
   */
  droppedFields: number | null;
};

/**
 * 1つの指し手から手順をたどった結果。
 */
export type BookLine = {
  /**
   * 最初の指し手。指定された文字列をそのまま返す
   */
  usiMove: string;
  /**
   * 最初の指し手を含む、進めた手数。
   *
   * 1 は、指した後の局面が定跡にないことを示す。0 は、最初の指し手を指せないことを示す
   */
  plies: number;
  stopped: BookWalkStop;
};

/**
 * 定跡に登録されている1つの指し手。`None` は、定跡に値がないか、値を読み取れなかったことを示す。
 */
export type BookMove = {
  /**
   * USI の形式の指し手（`7g7f`、`P*5e` など）
   */
  usiMove: string;
  /**
   * 相手の応手。定跡の値が `none` の場合は `None`
   */
  ponder: string | null;
  /**
   * 手番の側から見た評価値
   */
  value: number | null;
  /**
   * 評価値を計算した探索の深さ
   */
  depth: number | null;
  /**
   * 指し手の出現回数
   */
  count: number | null;
};

/**
 * 手順をたどる処理を終了した理由。
 */
export type BookWalkStop = "outOfBook" | "depthCap" | "brokenMove";

export type CancelSearchInput = { requestId: number };

/**
 * 1つの対局者の時計の表示の値
 */
export type ClockView = {
  /**
   * 残りの持ち時間。手番の経過時間は、指し手の決定または終局まで反映しない
   */
  mainMs: number;
  /**
   * 秒読みの設定の値
   */
  byoyomiMs: number;
};

/**
 * 2つの対局者の時計の状態
 */
export type ClocksView = {
  black: ClockView;
  white: ClockView;
  /**
   * `None` は、時計が動作していないことを示す。裁定を待っている場合と、終局した場合の他に、手番の途中でも、停止した
   * 探索の `bestmove` を待っている場合と、現在の時刻を取得できない場合は `None` になる
   */
  running: RunningClock | null;
};

/**
 * 棋譜の中の位置。開始局面からの手数と、その位置までに進んだ変化で表す。
 *
 * 索引を作成した時点の棋譜の内容に対する値である。その後に棋譜が編集されると、別の局面を指す場合がある。
 */
export type CursorLite = {
  tesuu: number;
  /**
   * `te` が `tesuu` 以下の変化だけを、`te` の昇順で格納する
   */
  forkPointers: Array<ForkPointer>;
};

/**
 * `engines/` の状態。
 */
export type DirInfo = {
  path: string;
  /**
   * 項目があるかどうか。リンク先がないシンボリックリンクも `true` になる。
   */
  exists: boolean;
  /**
   * フォルダへのシンボリックリンクは `Dir`、他のシンボリックリンクは `Symlink` になる。
   */
  kind: FsKind;
};

/**
 * `stop` に遅れて `bestmove` が返ったことのイベント。`request` の意味は `EngineExited` と同じである
 */
export type EngineAnswered = { request: number };

/**
 * `engines/` にある、エンジンの1つの候補。
 *
 * 開けないフォルダも、1つの候補として表す。この場合は `kind` が `Dir`、`launchability` が `Unreadable` になる。
 */
export type EngineCandidate = {
  /**
   * `engines/` からの相対パス。区切りは、全部の OS で `/` である。開けないフォルダの場合は、末尾が `/` になる。
   */
  entry: string;
  path: string;
  /**
   * 項目の種類。シンボリックリンクの場合は、リンク先の種類ではなく `Symlink` になる。
   */
  kind: FsKind;
  launchability: Launchability;
};

/**
 * 検討のエンジンが自分で終了したことのイベント。`request` は、そのプロセスを起動したリクエストの番号である。
 * 受信側は、最後のリクエストの番号と照合する
 */
export type EngineExited = { request: number; lastOutput: string | null };

/**
 * エンジンのフォルダを1回読み取った結果。
 */
export type EngineFilesIndex = {
  engine_root: string;
  engines_dir: DirInfo;
  engines: Array<EngineCandidate>;
  profiles: Array<ProfileCandidate>;
};

/**
 * エンジンが `usi` に返した名前、作者、オプションの定義
 */
export type EngineInfo = { name: string; author: string; options: Array<EngineOption> };

/**
 * エンジンが `usi` に返した、1つのオプションの定義
 */
export type EngineOption = {
  name: string;
  option_type: EngineOptionType;
  /**
   * 既定値の文字列。`default` がない定義と、読み取れない既定値では `None`
   */
  default_value: string | null;
};

/**
 * オプションの型と、型ごとの既定値、範囲、選択肢。`i32` の範囲を超える `Spin` の値は `None` になる
 */
export type EngineOptionType =
  | { Check: { default: boolean | null } }
  | { Spin: { default: number | null; min: number | null; max: number | null } }
  | { Combo: { default: string | null; vars: Array<string> } }
  | { Button: { default: string | null } }
  | { String: { default: string | null } }
  | { Filename: { default: string | null } };

/**
 * 検討のエンジンに指示が届かなくなったことのイベント。`request` の意味は `EngineExited` と同じである
 */
export type EngineUnresponsive = {
  request: number;
  reason: UnresponsiveReason;
  lastOutput: string | null;
};

/**
 * `eval_options.txt` の1行に記載されたオプション。
 */
export type EvalOption = { name: string; value: string };

/**
 * 評価値。`value` の意味は `kind` によって異なる
 */
export type Evaluation = { value: number; kind: EvaluationKind };

/**
 * 評価値の種類。`lowerbound` と `upperbound` は区別しない
 */
export type EvaluationKind = "Centipawn" | { MateInMoves: number } | { MateUnknown: boolean };

/**
 * `eval/` または `book/` の直下にある、選択できる1つのファイル。
 */
export type FileCandidate = {
  entry: string;
  path: string;
  /**
   * `File`、またはファイルへの `Symlink`。
   */
  kind: FsKind;
  /**
   * 評価関数の型（例: `HalfKA2 1024x2`）。`book/` のファイルの場合と、型を読み取れない場合は `None` になる。
   */
  eval_type?: string;
};

/**
 * 検索の結果に含まれるファイルの、識別子と絶対パスの対応。
 */
export type FilePathEntry = { fileId: number; absPath: string };

/**
 * ファイルツリーの1つの行。ワークスペース、フォルダ、棋譜のどれかを表す。
 */
export type FileTreeNode = {
  /**
   * 1回の走査の中で一意の識別子。走査ごとに割り当て直すので、別の走査の値と比較できない
   */
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  /**
   * フォルダの直下の行。棋譜の場合と、表示する行が1つもないフォルダの場合は `None` になる
   */
  children?: Array<FileTreeNode>;
  /**
   * 走査の上限に達したので、`children` に含めていない行がある場合に `true` になる。深さの上限のフォルダは、
   * 内容を確認しないで `true` にする
   */
  truncated?: boolean;
  /**
   * 更新時刻（UNIX 時刻の秒）。取得できない場合と、1970年より前の場合は `None` になる
   */
  lastModified?: number;
  /**
   * ファイルのバイト数。フォルダの場合は `None` になる
   */
  size?: number;
  /**
   * 小文字に変換した拡張子。フォルダの場合は `None` になる
   */
  extension?: string;
};

/**
 * 棋譜の分岐の位置で、変化に進んだことを表す値。
 */
export type ForkPointer = {
  /**
   * 変化の最初の手の手数
   */
  te: number;
  /**
   * 同じ手数の変化の中の、0から開始する番号。画面は1を加算した番号を表示する
   */
  forkIndex: number;
};

/**
 * ファイルの操作の失敗。
 *
 * `message` はログのための文で、OS またはライブラリのエラーの文を含む。画面の文は `code` から決定する。
 */
export type FsError = {
  code: FsErrorCode;
  message: string;
  /**
   * 失敗したパス。
   */
  path?: string | null;
  /**
   * `AlreadyExists` の場合の、同じ名前の既存の項目のパス。
   */
  existingPath?: string | null;
};

/**
 * 失敗の種類。フロントエンドは、この値から画面の文を決定する。
 */
export type FsErrorCode =
  | "already_exists"
  | "not_found"
  | "invalid_name_empty"
  | "invalid_name_reserved"
  | "invalid_name_separator"
  | "invalid_name_control"
  | "invalid_name_character"
  | "invalid_path"
  | "invalid_type"
  | "invalid_extension"
  | "extension_changed"
  | "invalid_destination"
  | "unreadable_name"
  | "root_not_deletable"
  | "kifu_conversion_failed"
  | "kifu_parse_failed"
  | "permission_denied"
  | "io"
  | "unknown";

/**
 * パスにある項目の種類。シンボリックリンクは、リンク先の種類ではなく `Symlink` になる。
 */
export type FsKind = "file" | "dir" | "symlink" | "unknown";

/**
 * 対局が発行するイベント
 */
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

/**
 * 対局の識別子。値は、フロントエンドから受け取る場合は検査していない。
 *
 * `Display` は、制御文字を置き換えて、長さを制限する。
 */
export type GameId = string & { readonly __rustType: "GameId" };

/**
 * 終局の理由
 */
export type GameOverReason =
  "resign" | "declareWin" | "timeout" | "engineFailure" | "rule" | "aborted" | "rulingTimeout";

/**
 * 対局の状態
 */
export type GamePhaseView =
  | { phase: "thinking"; side: Side }
  | { phase: "awaitingRuling"; lastMover: Side; usiMove: string }
  | { phase: "over"; result: GameResult };

/**
 * 終局の結果
 */
export type GameResult = {
  /**
   * `None` は、引き分けまたは勝敗なしである
   */
  winner: Side | null;
  reason: GameOverReason;
  /**
   * 理由の説明。長さは制限済みである
   */
  detail: string | null;
};

/**
 * 1局の設定
 */
export type GameSettings = {
  black: PlayerSpec;
  white: PlayerSpec;
  blackTime: TimeLimit;
  whiteTime: TimeLimit;
  /**
   * 棋譜の開始局面の SFEN。`startpos` は使用できない
   */
  startSfen: string;
  /**
   * 棋譜の開始局面から、対局を開始する局面までの指し手
   */
  initialMoves?: Array<string>;
  /**
   * エンジンの時間切れを負けにするかどうか。人の時間切れは、常に負けになる
   */
  enforceEngineTimeout?: boolean;
};

/**
 * ある時点の対局の状態
 */
export type GameSnapshot = {
  gameId: GameId;
  blackName: string;
  whiteName: string;
  phase: GamePhaseView;
  /**
   * 棋譜の開始局面からの指し手。裁定を待っている指し手は含まない
   */
  moves: Array<string>;
  clocks: ClocksView;
};

/**
 * 1つの棋譜の、棋譜の情報を読み取った結果。
 */
export type HeaderRead =
  | { status: "read"; path: string; fields: Array<[string, string]>; stamp: string | null }
  | { status: "unchanged"; path: string }
  | { status: "failed"; path: string; error: FsError };

/**
 * 棋譜の情報を読み取る、1つの棋譜の指定。`stamp` は、前回の [`HeaderRead::Read`] の `stamp` である。
 */
export type HeaderRequest = { path: string; stamp: string | null };

/**
 * `EVT_INDEX_PROGRESS` のペイロード。
 *
 * 全件の構築では、完了の時点に、`current_path` が空で、`done_files` が `total_files` と等しい値を1回発行する。
 */
export type IndexProgressPayload = { currentPath: string; doneFiles: number; totalFiles: number };

/**
 * 画面に発行する、索引の状態。
 *
 * `store::snapshot::IndexState` とは別の型である。全件の構築に失敗した場合は、
 * 索引の状態が `Building` のまま、画面には `Empty` を発行する。
 */
export type IndexState = "Empty" | "Restoring" | "Building" | "Ready" | "Updating";

/**
 * `EVT_INDEX_STATE` のペイロード。`IndexStatePayload::of` で作成する。
 */
export type IndexStatePayload = {
  state: IndexState;
  dirtyCount: number;
  /**
   * 索引を作成できた棋譜の数。
   *
   * `total_files` との差が、検索の結果に含まれない棋譜の数になるのは、`state` が `Ready` の場合だけである。
   * `Building` と `Updating` では、差にまだ処理していない棋譜を含む。
   */
  indexedFiles: number;
  totalFiles: number;
  /**
   * 最後の走査が失敗したかどうか。`true` の場合、`dirty_count` の0は差分がないことを意味しない。
   */
  scanFailed: boolean;
  /**
   * 走査は完了したが、読み取れなかった場所があるかどうか
   */
  partiallyUnreadable: boolean;
};

/**
 * `EVT_INDEX_WARN` の警告の対象。画面は、`Place` の警告を `File` の警告より先に表示する。
 */
export type IndexWarnKind = "place" | "file";

/**
 * `EVT_INDEX_WARN` のペイロード。索引を作成している間に発生した、1件の問題を表す。
 *
 * 棋譜の一部だけを索引に追加した場合も発行するので、棋譜の全体が索引にないことを意味しない。
 * `IndexWarnPayload::place` または `IndexWarnPayload::file` で作成する。
 * `Deserialize` を実装しない理由は、`SearchErrorPayload` と同じである。
 */
export type IndexWarnPayload = {
  kind: IndexWarnKind;
  /**
   * 警告の対象のパス。場所が分からない場合は空の文字列である
   */
  path: string;
  message: ScreenMessage;
};

/**
 * ファイルへの1回の変更。
 */
export type KeybindingsEdit = {
  /**
   * 変更を作成した時点で読み込んでいた項目。ファイルがなかった場合は `None` である。
   */
  expected: unknown[] | null;
  /**
   * 削除する項目の、`expected` の中の0から数えた位置。
   */
  remove: Array<number>;
  /**
   * 末尾に追加する項目。
   */
  append: unknown[];
};

/**
 * ファイルを読み込んだ結果。
 */
export type KeybindingsFile =
  | { stage: "missing" }
  | { stage: "read"; version: number; entries: unknown[] }
  | { stage: "invalidJson"; line: number; column: number }
  | { stage: "wrongShape"; problem: ShapeProblem }
  | { stage: "unreadable"; reason: string };

/**
 * 棋譜のファイルの形式。
 */
export type KifuFormat = "kif" | "ki2" | "csa" | "jkf";

/**
 * 実行ファイルを起動できる見込み。起動できない理由が2つ以上ある場合は、`Unreadable`、
 * `WrongPlatform`、`NotExecutable`、`Quarantined` の順で、最初に該当した1つになる
 */
export type Launchability =
  "ready" | "notExecutable" | "quarantined" | "unreadable" | "wrongPlatform";

/**
 * ファイルを読み込んだ結果。
 */
export type LoadedPresets = {
  /**
   * 形式は、フロントエンドの `EnginePreset` が定義する。
   */
  presets: unknown[];
  /**
   * 読み込んだ時点の内容を識別する値。保存するときに指定する。
   * ファイルがない場合と、読み取れない場合は `None` である。
   */
  revision: string | null;
  /**
   * `false` の場合は、保存が失敗する。
   */
  writable: boolean;
  /**
   * 読み取れないので `presets` に含めていない件数。保存しても、ファイルから削除しない。
   * 新しいバージョンのファイルの場合は、数えないで0にする。
   */
  unreadableCount: number;
  loadNotice: PresetsLoadNotice | null;
};

export type LookupBookMovesInput = {
  handle: number;
  /**
   * 局面の SFEN。`position`、`sfen`、手数は省略できる。`startpos` も指定できる。
   *
   * 数字ではない手数と、`moves` などの余分なトークンは `InvalidSfen` で失敗する
   */
  sfen: string;
};

/**
 * 詰み探索の結論
 */
export type MateConclusion =
  | { kind: "mate"; moves: Array<string> }
  | { kind: "winFound"; plies: number; moves: Array<string> }
  | { kind: "noMate" }
  | { kind: "timeout" }
  | { kind: "cancelled" }
  | { kind: "notSupported" }
  | { kind: "unreadable" }
  | { kind: "engineExited" }
  | { kind: "stopUnanswered" };

/**
 * 詰み探索の完了のイベント。`result` は、最後に受信した候補手である
 */
export type MateSearchFinished = {
  sessionId: string;
  conclusion: MateConclusion;
  result: AnalysisResult;
};

/**
 * 詰み探索の途中経過のイベント
 */
export type MateSearchUpdate = { sessionId: string; result: AnalysisResult };

/**
 * 詰み探索を開始できなかった理由
 */
export type MateStartFailure =
  | { kind: "analysisUnresponsive" }
  | { kind: "engineFailed"; failure: StartFailure }
  | { kind: "superseded" }
  | { kind: "refused"; message: string };

/**
 * 1つの局面が現れる、棋譜と位置。
 */
export type Occurrence = {
  fileId: number;
  /**
   * この値を作成した時点のファイルの世代。現在の世代は `FileEntry` が保持する
   */
  gen: number;
  nodeId: number;
};

export type OpenBookInput = {
  /**
   * 定跡のファイルの絶対パス。
   *
   * 空のパス、NUL を含むパス、相対パス、リンク先の形式が異なるシンボリックリンクは `InvalidPath`、
   * フォルダは `InvalidType` で失敗する
   */
  path: string;
};

export type OpenProjectInput = { rootDir: string };

/**
 * `open_project` の戻り値。`total_files` は、復元した索引、または走査の結果の、棋譜の数である。
 */
export type OpenProjectOutput = { totalFiles: number };

/**
 * オプションの入力欄の分類
 */
export type OptionGroup = "book";

/**
 * 対局者の設定
 */
export type PlayerSpec =
  | { kind: "human"; name: string }
  | {
      kind: "engine";
      name: string;
      enginePath: string;
      /**
       * `None` の場合は、実行ファイルのフォルダを使用する
       */
      workDir?: string | null;
      /**
       * 利用者が指定した値。送る順序は、エンジンの定義の順序である。評価関数と定跡は含めないで、`eval_path` と
       * `book` で指定する
       */
      options?: Array<SetOptionValue>;
      /**
       * ファイルまたはフォルダの絶対パス
       */
      evalPath?: string | null;
      book?: BookChoice | null;
      /**
       * 相手の手番の間も、エンジンに探索させるかどうか
       */
      ponder?: boolean;
    };

/**
 * 検索の結果の1件。
 */
export type PositionHit = { occ: Occurrence; cursor: CursorLite };

/**
 * 読み込みで、利用者に通知する結果。`reason` は OS またはライブラリのエラーの文である。
 */
export type PresetsLoadNotice =
  | { kind: "migrated"; from: number; backup: string }
  | { kind: "backupFailed"; reason: string }
  | { kind: "migrationFailed"; reason: string }
  | { kind: "recovered"; destination: string }
  | { kind: "notRecovered"; reason: string }
  | { kind: "newerVersion"; version: number }
  | { kind: "unreadable"; reason: string };

/**
 * エンジンの情報を取得した結果。`token` と `engine_path` は、リクエストの値をそのまま返す
 */
export type ProbeOutcome = {
  token: number;
  enginePath: string;
  name: string;
  author: string;
  definitions: Array<UsiOptionDef>;
  /**
   * アプリが値を決定するオプションの名前。利用者の値としては送らない
   */
  reserved: Array<string>;
};

/**
 * 1つの評価関数と定跡のフォルダ。`eval/` と `book/` の少なくとも片方がある。
 */
export type ProfileCandidate = {
  name: string;
  path: string;
  has_eval_dir: boolean;
  has_book_dir: boolean;
  /**
   * `eval/` の直下のファイル。評価関数ではない名前または拡張子のファイルを除外する。
   */
  eval_files: Array<FileCandidate>;
  /**
   * `eval/eval_options.txt` に記載されたオプション。ファイルがない場合と、読み取れない場合は、
   * 空になる。エンジンは、この値で、受信した値を上書きする。
   */
  eval_options: Array<EvalOption>;
  /**
   * `eval_options.txt` が、`eval/` になく、フォルダの直下にある場合に `true` になる。エンジンは、
   * このファイルを読み込まない。
   */
  eval_options_outside_eval: boolean;
  book_files: Array<FileCandidate>;
};

/**
 * 動作している時計。時刻は UNIX エポックからのミリ秒で、表示だけに使用する
 */
export type RunningClock = {
  side: Side;
  /**
   * 持ち時間が0になる時刻。0になった後は、過去の時刻である
   */
  mainZeroAt: number;
  /**
   * 秒読みが0になる時刻。持ち時間が残っている間は、現在の時刻との差が `ClockView::byoyomi_ms` を超える
   */
  byoyomiZeroAt: number;
};

export type SaveFailure = {
  kind: SaveFailureKind;
  /**
   * ログのための文。
   */
  message: string;
};

/**
 * 保存の失敗の種類。どの失敗でも、ファイルは変更しない。
 */
export type SaveFailureKind = "conflict" | "readOnly" | "io" | "invalid";

/**
 * 変更を適用した結果。`file` は、処理の後のファイルの内容である。
 */
export type SaveOutcome =
  | { outcome: "saved"; file: KeybindingsFile }
  | { outcome: "conflict"; file: KeybindingsFile }
  | { outcome: "blocked"; file: KeybindingsFile };

/**
 * 画面に表示できる文。作成できるのは `for_screen` だけである。
 *
 * `Deserialize` を実装しない。実装すると、`for_screen` を経由しないで作成できる。
 */
export type ScreenMessage = string;

/**
 * `EVT_SEARCH_BEGIN` のペイロード。
 */
export type SearchBeginPayload = {
  requestId: number;
  /**
   * 検索を開始した時点で、索引の状態が `Ready` ではなかったかどうか。`true` の場合、
   * 結果が最新ではない可能性がある
   */
  stale: boolean;
};

/**
 * `EVT_SEARCH_CHUNK` のペイロード。1回の検索で、複数回発行する。
 *
 * `files` は、`chunk` のヒットの全部の `FileId` のパスを、重複なしで含む。
 * 前のイベントで発行したパスも、もう一度含める。
 */
export type SearchChunkPayload = {
  requestId: number;
  chunk: Array<PositionHit>;
  files: Array<FilePathEntry>;
};

/**
 * `EVT_SEARCH_END` のペイロード。
 *
 * 中止した検索でも発行する場合があるので、全部のヒットを発行したことを意味しない。
 * 失敗した検索では発行しない。発行する条件は `QueryService::start_search` に記載している。
 */
export type SearchEndPayload = { requestId: number };

/**
 * `EVT_SEARCH_ERROR` のペイロード。
 *
 * `Deserialize` を実装しない。文字列から `ScreenMessage` を作成できると、`for_screen` を経由しない文を含められるためである。
 */
export type SearchErrorPayload = {
  requestId: number;
  /**
   * 失敗の理由。局面の文字列を読み取れない場合は、英語の文になる。
   */
  message: ScreenMessage;
};

export type SearchPositionInput = {
  /**
   * 検索する局面。形式は `position_key_from_sfen` が受け付ける文字列である。
   */
  sfen: string;
  /**
   * 1つの `EVT_SEARCH_CHUNK` に含めるヒットの数の上限。1から10,000の範囲の外の値は、範囲の端の値にする
   */
  chunkSize: number;
};

export type SearchPositionOutput = { requestId: number };

/**
 * `setoption` で送る1つの値。エンジンが返した定義は `EngineOption` である
 */
export type SetOptionValue = { name: string; value: string };

/**
 * JSON として読み取れるが、キーの割り当てのファイルの形式と異なる理由。
 */
export type ShapeProblem = "notAnObject" | "keybindingsNotAnArray" | "versionNotAPositiveInteger";

/**
 * 先手または後手
 */
export type Side = "black" | "white";

/**
 * 起動の失敗。画面の文は `kind` から決定する。`message` はログだけに使用する。`last_output` は、エンジンの状態の
 * 詳細に表示する。`message` と `last_output` は、長さを制限して、制御文字を置き換えてある
 */
export type StartFailure = {
  kind: StartFailureKind;
  message: string;
  /**
   * エンジンの直前の出力
   */
  lastOutput: string | null;
  /**
   * エンジンが拒否した評価関数のファイルの型。`EvalTypeMismatch` で、ファイルから読み取れた場合だけ値がある
   */
  evalType: string | null;
};

/**
 * 起動の失敗の種類。画面の文はこの値から決定する
 */
export type StartFailureKind =
  | "spawnFailed"
  | "quarantined"
  | "notUsi"
  | "exitedEarly"
  | "evalTypeMismatch"
  | "timedOut"
  | "invalidValue"
  | "cancelled"
  | "other";

/**
 * 検討のエンジンの起動の成功
 */
export type StartOutcome = { info: EngineInfo; warnings: Array<StartWarning> };

/**
 * 起動は成功したが、送らなかった値、または変更して送った値
 */
export type StartWarning =
  | { kind: "notDeclared"; name: string }
  | { kind: "overriddenByBinding"; name: string }
  | { kind: "clamped"; name: string; value: string }
  | { kind: "notInVars"; name: string; value: string }
  | { kind: "evalNotSupported" }
  | { kind: "evalNotChosen"; name: string }
  | { kind: "evalNeedsFile"; name: string }
  | { kind: "bookNotSupported" }
  | { kind: "bookNameNotInVars"; file: string }
  | { kind: "bookCannotBeDisabled" }
  | { kind: "bookPathCheckTimedOut"; file: string }
  | { kind: "bookNotLoaded"; file: string }
  | { kind: "bookLoadUnconfirmed"; file: string }
  | { kind: "invalidType"; name: string; value: string };

/**
 * 検討の停止の結果
 */
export type StopOutcome = "stopped" | "unanswered";

/**
 * 1つの対局者の持ち時間の設定。単位はミリ秒である
 */
export type TimeLimit = {
  mainMs: number;
  byoyomiMs: number;
  /**
   * 指し手を決定するたびに追加する時間。最初の手番の残り時間にも含める
   */
  incrementMs: number;
};

/**
 * 検討のエンジンに指示が届かない理由
 */
export type UnresponsiveReason = "noAnswer" | "unwritable";

/**
 * `updater.json` の内容。
 */
export type UpdaterState = {
  /**
   * 利用者がスキップしたバージョン。
   */
  skippedVersion: string | null;
  /**
   * 更新の確認が最後に成功した時刻。UNIX 時刻のミリ秒である。
   */
  lastCheckedMs: number | null;
};

/**
 * 画面に入力欄を表示するための、1つのオプションの定義。プリセットのファイルに保存する形なので、
 * `EngineOption` とは別の型である
 */
export type UsiOptionDef = {
  name: string;
  /**
   * 日本語の名前。プリセットのファイルには保存しない
   */
  label?: string;
  /**
   * 入力欄の分類。プリセットのファイルには保存しない
   */
  group?: OptionGroup;
  /**
   * 定跡を使用する起動で、利用者が値を指定していない場合に、アプリが送る値。プリセットのファイルには
   * 保存しない
   */
  sentWithBook?: string;
} & (
  | { type: "check"; default: boolean | null }
  | { type: "spin"; default: number | null; min: number | null; max: number | null }
  | { type: "combo"; default: string | null; vars: Array<string> }
  | { type: "string"; default: string | null }
  | { type: "filename"; default: string | null }
  | { type: "button" }
);

export type WalkBookLinesInput = {
  /**
   * `position` の局面の指し手。`lookup_book_moves` が返した `usi_move` を指定する。
   *
   * 検索の回数は、指し手の数に比例する
   */
  moves: Array<string>;
  handle: number;
  /**
   * 局面の SFEN。`position`、`sfen`、手数は省略できる。`startpos` も指定できる。
   *
   * 数字ではない手数と、`moves` などの余分なトークンは `InvalidSfen` で失敗する
   */
  sfen: string;
};

/**
 * 監視が、ワークスペースの変更を検出できるかどうか。
 */
export type WatchStatus = "watching" | "pending" | "lost";

/**
 * `write_kifu_to_file` の引数。
 */
export type WriteKifuRequest = {
  jkf: unknown;
  file_path: string;
  /**
   * 書き込む形式。`file_path` の拡張子と一致するかどうかを検査しない。
   */
  format: KifuFormat;
};

/**
 * `write_kifu_to_file` の結果。
 */
export type WriteKifuResponse = {
  success: boolean;
  /**
   * 失敗の理由。日本語の文と、OS のエラーなどの英語の文がある。成功した場合は `None` になる。
   */
  error?: string | null;
};
