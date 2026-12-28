import type { FileTreeNode } from "@/entities/file-tree/model/types";

/**
 * `path` がワークスペースのフォルダのパスである場合に真を返す。`fileTree` が `null` の場合は偽を
 * 返す。
 *
 * 設定の `root_dir` とは比較できない。Rust がファイルツリーのパスのシンボリックリンクを
 * 解決するので、異なる文字列になる場合がある
 */
export function isProjectRoot(path: string, fileTree: FileTreeNode | null): boolean {
  return fileTree !== null && path === fileTree.path;
}
