/**
 * ワークスペースの監視が、あるルートの変化を拾えているか。`src-tauri/src/workspace/watch.rs` の `WatchStatus` の写し。
 *
 * - `watching`: 拾えている
 * - `pending`: そのルートの監視をまだ作っていないか、作っている最中
 * - `lost`: 作れなかったか、エラーを返した。ワークスペースを開き直すまで戻らない
 */
export type WatchStatus = "watching" | "pending" | "lost";

export type RustFileTreeNode = {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  children?: RustFileTreeNode[];
  /** 走査を打ち切った。false のときは欄ごと出ない（Rust 側の `skip_serializing_if`） */
  truncated?: boolean;
  /** 更新時刻（unix 秒）。取れないと欄ごと出ない（Rust 側は `Option`） */
  lastModified?: number;
  size?: number;
  extension?: string;
};
