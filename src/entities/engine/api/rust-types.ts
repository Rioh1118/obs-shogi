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

/** `setoption` 1件（Rust の `SetOptionValue`）。並べた順に送られる */
export type SetOptionValue = {
  name: string;
  value: string;
};

/** 解析の起動で選んだ定跡（Rust の `BookChoice`）。`path` は絶対パス */
export type BookChoice = {
  path: string;
  useInAnalysis: boolean;
};

/**
 * 起動で送らなかった、または変えて送った設定（Rust の `StartWarning`）。起動はできている。
 * 画面の文言は種類から組む（`app/providers/bridges/startWarningNotice.ts`）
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
 * プリセットに保存するオプションの定義1件（Rust の `UsiOptionDef`）。画面に欄を出すためだけに使い、
 * 送るときは起動のたびの申告を見る。**ファイルに残る形なので、変えるときはプリセットの版を上げる**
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
 * 画面の名前と分類（Rust の `option_labels`）。辞書に無い名前は持たない。
 * 取得の結果にだけ載り、プリセットには保存しない（`storedDefinitions` が外す）
 */
export type UsiOptionLabel = {
  label?: string;
  /** 定跡の設定であることを示す */
  group?: "book";
  /** 定跡を使う回に、値を決めていなければアプリが送る値（Rust の `binding::sent_with_book`） */
  sentWithBook?: string;
};

/** エンジンの申告を取った結果（Rust の `ProbeOutcome`） */
export type ProbeOutcome = {
  /** 受けた番号をそのまま返す。いまの取得でなければ捨てる */
  token: number;
  /** 受けたパスをそのまま返す */
  enginePath: string;
  name: string;
  author: string;
  /** 申告の順 */
  definitions: UsiOptionDef[];
  /** 評価関数・定跡・固定値が持つ名前（Rust の `binding::reserved_names`）。利用者の値としては送らない */
  reserved: string[];
};

/** 解析の起動が返すもの（Rust の `StartOutcome`） */
export type StartOutcome = {
  info: EngineInfo;
  warnings: StartWarning[];
};

/**
 * エンジンを起動できなかった理由の種類（Rust の `StartFailureKind`）。
 * 利用者が取れる行動で分けてある。画面の文言はこれから組む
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

/** `start_analysis_engine` が断ったときの値（Rust の `StartFailure`）。`message` はエンジンの出力を含みうる */
export type StartFailure = {
  kind: StartFailureKind;
  /** エンジンが最後に出した行の要約（stderr を先に最大3行）。無ければ `null` */
  lastOutput: string | null;
  message: string;
  /** 選んだ評価関数の型（`HalfKA2 1024x2` など）。`evalTypeMismatch` で読めたときだけ */
  evalType: string | null;
};

type EvaluationKind = "Centipawn" | { MateInMoves: number } | { MateUnknown: boolean };

export type Evaluation = {
  value: number;
  kind: EvaluationKind;
};

export type AnalysisCandidate = {
  rank: number;
  first_move?: string | null;
  pv_line: string[];
  evaluation?: Evaluation | null;
  depth?: number | null;
  nodes?: number | null;
  time_ms?: number | null;
  /**
   * 定跡の手で、エンジンが読んでいない。Rust は必ず載せる。省略できるのは、テストの見本が書かずに済むため
   */
  from_book?: boolean;
};

export type AnalysisResult = {
  candidates: AnalysisCandidate[];
  mate_sequence?: string[] | null;
};

/** エンジンに指示が通らなくなった理由（Rust の `UnresponsiveReason`） */
export type UnresponsiveReason = "noAnswer" | "unwritable";
