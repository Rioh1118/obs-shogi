export type { FsError } from "@/entities/file-tree/api/error";
export type { WatchStatus } from "@/shared/api/wire.gen";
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
export { isSameOrDescendantPath, separatorOf } from "@/entities/file-tree/lib/path";
