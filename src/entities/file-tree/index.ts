/**
 * このスライスの公開 API。名前を明示して列挙する。
 *
 * `export *` にすると、モジュールにシンボルを1つ足しただけで公開 API が黙って広がる。
 * `src/__tests__/sliceBarrels.test.ts` は「barrel が公開しているものを外から
 * 直に読まない」を強制するので、公開 API が広がるほど内部の関数にもその規則が掛かる。
 *
 * ここに並べるのは**スライスの外に呼び出し側があるものだけ**。増やすときは呼び出し側と一緒に足す。
 */
export type { FsError } from "@/entities/file-tree/api/error";
export type { WatchStatus } from "@/entities/file-tree/api/rust-types";
export {
  asFsError,
  describeFsError,
  fsErrorTier,
  isNameInputError,
  isOperationAlreadyCommitted,
  isResolvedByConflictDialog,
} from "@/entities/file-tree/api/error";
export { commitName, type CommitOutcome } from "@/entities/file-tree/lib/commitName";
export { isProjectRoot } from "@/entities/file-tree/lib/isProjectRoot";
export { nodePathMarker } from "@/entities/file-tree/lib/scrollNodeIntoView";
export type {
  CreatedRecordFile,
  FileTreeNode,
  FileTreeFailure,
  FileConflictRequest,
  FileConflictState,
} from "@/entities/file-tree/model/types";
export { useFileTree } from "@/entities/file-tree/model/useFileTree";
export { useFileTreeActions } from "@/entities/file-tree/model/useFileTreeActions";
export { usePickFolder } from "@/entities/file-tree/model/usePickFolder";
export { useSaveDir } from "@/entities/file-tree/model/useSaveDir";
export { FileTreeProvider } from "@/entities/file-tree/model/provider";
export { default as FsErrorView } from "@/entities/file-tree/ui/FsErrorView";
export { readText } from "@/entities/file-tree/api/service";
