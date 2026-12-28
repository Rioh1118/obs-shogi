/**
 * 棋譜1つの、棋譜の情報の読み取りの結果。
 *
 * - `read`: 読み取った。`fields` は、項目の名前と値の組を、ファイルに記載されている順に並べた
 *   配列である。項目の名前は、棋譜の形式に関係なく、KIF の名前である。`stamp` は、次の読み取りで
 *   変更の有無の判定に使用する値で、更新の直後のファイルでは `null` になる
 * - `unchanged`: `stamp` が現在のファイルと一致したので、読み取っていない。前回の `fields` を
 *   使用する
 * - `failed`: 読み取れなかった
 */
export type HeaderRead =
  | {
      status: "read";
      path: string;
      fields: [string, string][];
      stamp: string | null;
    }
  | { status: "unchanged"; path: string }
  | { status: "failed"; path: string; error: HeaderReadError };

/**
 * 棋譜の情報を読み取る棋譜。`stamp` には前回の {@link HeaderRead} の `stamp` を指定する。前回の
 * 値がない場合は `null` を指定する。
 */
export type HeaderRequest = { path: string; stamp: string | null };

type HeaderReadError = { code: string; message: string; path?: string | null };

/**
 * 検索と表示に使用する、対局の情報。`null` は、項目がないか、値が空であることを表す。`date` は
 * `YYYY/MM/DD` の形式で、日付として読み取れない場合も `null` になる。
 */
export type GameInfo = {
  sente: string | null;
  gote: string | null;
  event: string | null;
  date: string | null;
  openings: string[];
  timeLimit: string | null;
  site: string | null;
  tags: string[];
};
