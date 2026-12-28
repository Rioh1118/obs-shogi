export type EngineInfo = {
  name: string;
  author: string;
  options: EngineOption[];
};

type EngineOption = {
  name: string;
  option_type: EngineOptionType;
  default_value?: string;
  current_value?: string;
};

type EngineOptionType = {
  Check?: { default?: boolean };
  Spin?: { default?: number; min?: number; max?: number };
  Combo?: { default?: string; vars: string[] };
  Button?: { default?: string };
  String?: { default?: string };
  Filename?: { default?: string };
};

/** エンジンに `setoption` で送る、オプションの名前と値 */
export type SetOptionValue = {
  name: string;
  value: string;
};

/**
 * 検討に使用する定跡。`path` は絶対パスである。`useInAnalysis` が偽の場合は、定跡を使用しない設定を
 * エンジンに送る
 */
export type BookChoice = {
  path: string;
  useInAnalysis: boolean;
};

/** エンジンの起動で送らなかった設定、または変更して送った設定。エンジンの起動は成功している */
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
 * エンジンが返したオプションの定義。入力欄の表示に使用する。プリセットのファイルに保存する
 * 形式である
 */
export type UsiOptionDef = UsiOptionLabel &
  (
    | { name: string; type: "check"; default: boolean | null }
    | { name: string; type: "spin"; default: number | null; min: number | null; max: number | null }
    | { name: string; type: "combo"; default: string | null; vars: string[] }
    | { name: string; type: "string"; default: string | null }
    | { name: string; type: "filename"; default: string | null }
    | { name: string; type: "button" }
  );

/**
 * 画面に表示するオプションの名前と分類。`ProbeOutcome` の定義だけにある。プリセットのファイルに
 * 保存した定義にはない
 */
export type UsiOptionLabel = {
  label?: string;
  /** 定跡のオプションである場合だけ設定する */
  group?: "book";
  /** 定跡を使用する場合で、利用者が値を指定していないときに、アプリがエンジンに送る値 */
  sentWithBook?: string;
};

/** エンジンを起動して読み込んだ情報 */
export type ProbeOutcome = {
  /** `probeEngine` が返した `token` と同じ値 */
  token: number;
  enginePath: string;
  name: string;
  author: string;
  /** エンジンが返した順序の定義 */
  definitions: UsiOptionDef[];
  /** アプリが値を決定するオプションの名前。利用者の値はエンジンに送らない */
  reserved: string[];
};

export type StartOutcome = {
  info: EngineInfo;
  warnings: StartWarning[];
};

/** エンジンを起動できなかった理由の種類 */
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
 * `start_analysis_engine` と `probe_engine` が拒否した場合の値。`message` には、エンジンの出力が
 * 含まれる場合がある
 */
export type StartFailure = {
  kind: StartFailureKind;
  /** エンジンが最後に出力した行。出力がない場合は `null` */
  lastOutput: string | null;
  message: string;
  /** 選択した評価関数の型。`kind` が `evalTypeMismatch` で、型を読み取れた場合だけ設定する */
  evalType: string | null;
};

type EvaluationKind = "Centipawn" | { MateInMoves: number } | { MateUnknown: boolean };

/**
 * エンジンが返した評価値。手番の側の値である。`value` の単位は、`kind` が `Centipawn` の場合は
 * センチポーン、`MateInMoves` の場合は詰みまでの手数で、負の値は、手番の側が詰まされることを示す。`MateUnknown` は、手数が不明な
 * 詰みである。`true` は手番の側の勝ちを示す
 */
export type Evaluation = {
  value: number;
  kind: EvaluationKind;
};

/**
 * 検討の候補手。指し手は USI の形式である。`rank` は、候補手の順位（USI の `multipv`）で、1 から
 * 開始する
 */
export type AnalysisCandidate = {
  rank: number;
  first_move?: string | null;
  pv_line: string[];
  evaluation?: Evaluation | null;
  depth?: number | null;
  nodes?: number | null;
  time_ms?: number | null;
  /** 定跡の指し手の場合は真。エンジンは読み筋を探索していない */
  from_book?: boolean;
};

export type AnalysisResult = {
  candidates: AnalysisCandidate[];
  mate_sequence?: string[] | null;
};

/**
 * エンジンが応答しない理由。`noAnswer` は、`stop` に `bestmove` を返さないことを示す。
 * `unwritable` は、エンジンに指示を書き込めないことを示す
 */
export type UnresponsiveReason = "noAnswer" | "unwritable";
