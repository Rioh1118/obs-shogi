import type { FileTreeNode } from "@/entities/file-tree/model/types";

/**
 * `path` がワークスペースのフォルダのパスである場合に真を返す。`fileTree` が `null` の場合は偽を
 * 返す。
 *
 * 設定の `root_dir` は、比較に使用しない。Rust がパスを解決できない場合に、ファイルツリーのパスと異なる文字列に
 * なるためである
 */
export function isProjectRoot(path: string, fileTree: FileTreeNode | null): boolean {
  return fileTree !== null && path === fileTree.path;
}
