/**
 * 棋譜1本のヘッダを読んだ結果。綴りは Rust の `workspace::headers::HeaderRead`。
 *
 * `fields` はファイルに書いてある順の `[欄, 値]`。欄の名前は KIF の綴り（`先手`・`棋戦`…）で、
 * CSA と JKF も Rust がこの綴りへ写してから返す。
 */
export type HeaderRead =
  | {
      status: "read";
      path: string;
      fields: [string, string][];
      /** 中身が変わったかを見分ける stat の値。次に読むとき送り返す。更新されたばかりの棋譜は `null` */
      stamp: string | null;
    }
  /** 送った stat の値が今の stat の値と同じなので、Rust は読んでいない。前に読んだ欄がそのまま使える */
  | { status: "unchanged"; path: string }
  | { status: "failed"; path: string; error: HeaderReadError };

/** 読んでほしい棋譜1本。`stamp` は前に読んだときに返った stat の値で、無ければ `null` */
export type HeaderRequest = { path: string; stamp: string | null };

/**
 * 読めなかった理由。綴りは Rust の `FsError` で、`entities/file-tree` の `FsError` と同じ形。
 *
 * その型を借りない。借りると entity どうしの横の import が1つ増え、ここが使うのは
 * 「読めなかった」ことだけで、理由の訳（`describeFsError`）は要らない。
 */
type HeaderReadError = { code: string; message: string; path?: string | null };

/**
 * 検索と表示に使う対局の情報。ヘッダの欄から組む（`gameInfoOf`）。
 *
 * 無い欄は `null`。空文字にしないのは、「書いてあるが空」と「書いていない」を
 * 表示の側で分けずに済ませるため（どちらも出さない）。
 */
export type GameInfo = {
  sente: string | null;
  gote: string | null;
  event: string | null;
  /** 対局日。`YYYY/MM/DD` の形に揃えられたときだけ入る */
  date: string | null;
  /** 戦型。ヘッダの `戦型` と、`*` で始まるヘッダのコメントのうち戦型を名乗る欄 */
  openings: string[];
  timeLimit: string | null;
  site: string | null;
  /** タグ。ヘッダの `tags`（カンマでつないだ1欄）を割ったもの。無ければ空 */
  tags: string[];
};
