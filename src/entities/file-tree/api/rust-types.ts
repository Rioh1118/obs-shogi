/**
 * ワークスペースの監視の状態。
 *
 * - `watching`: アプリの外の変更を検出できる
 * - `pending`: 監視を開始していないか、開始の途中である
 * - `lost`: 監視を開始できなかったか、監視がエラーを返したか、監視が停止した。ワークスペースを開き直すまで復帰しない
 */
export type WatchStatus = "watching" | "pending" | "lost";

export type RustFileTreeNode = {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  children?: RustFileTreeNode[];
  /** 走査の上限に達して、`children` に一部の項目がない場合は真 */
  truncated?: boolean;
  /** 更新の時刻。単位は UNIX 時間の秒である */
  lastModified?: number;
  size?: number;
  extension?: string;
};
