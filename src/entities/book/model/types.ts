export type BookFormat = "yaneuraouDb" | "aperyBin" | "shogiGuiSbk" | "yaneuraouYbb";

export type BookMove = {
  /** USI の形式の指し手（例: `7g7f`、`P*5e`） */
  usiMove: string;
  ponder: string | null;
  /** 手番の側から見た評価値 */
  value: number | null;
  depth: number | null;
  count: number | null;
};

export type BookInfo = {
  handle: number;
  path: string;
  format: BookFormat;
  /**
   * 定跡が保持している局面の数。数えられない形式の場合は `null` である。`0` は局面がないことを示す
   */
  positionCount: number | null;
  /**
   * 読み取れなかったので破棄した、応手、評価値、深さ、出現回数の値の数。`0` ではない場合は、
   * `BookMove` の `null` に、読み取れなかった値が含まれる
   */
  droppedFields: number | null;
};

/**
 * 定跡をたどる処理が終了した理由。`outOfBook` は次の局面が定跡にない場合、`depthCap` は手数の上限に
 * 達した場合、`brokenMove` は定跡の指し手を局面に適用できない場合である
 */
export type BookWalkStop = "outOfBook" | "depthCap" | "brokenMove";

export type BookLine = {
  usiMove: string;
  /** たどった手数。`usiMove` の1手を含む */
  plies: number;
  stopped: BookWalkStop;
};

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

export type BookError = {
  code: BookErrorCode;
  /** Rust が作成した、利用者に表示する文。分岐には `code` を使用する */
  message: string;
  path: string | null;
};
