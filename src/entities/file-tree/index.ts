export type { FsError } from "@/entities/file-tree/api/error";
export type { WatchStatus } from "@/shared/api/wire.gen";
export {
  asFsError,
  describeFsError,
  fsErrorTier,
  isNameInputError,
  isOperationAlreadyCommitted,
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
export type { SaveDirMemory } from "@/entities/file-tree/model/useSaveDir";
export { useNewKifuFile } from "@/entities/file-tree/model/useNewKifuFile";
export { gameInfoOf, NO_PLAYER_NAMES } from "@/entities/file-tree/lib/playerNames";
export { FileTreeProvider } from "@/entities/file-tree/model/provider";
export { default as FsErrorView } from "@/entities/file-tree/ui/FsErrorView";
export { default as NewKifuForm } from "@/entities/file-tree/ui/NewKifuForm";
export { KifuFileFields, PlayerNameFields } from "@/entities/file-tree/ui/NewKifuFields";
export { readText } from "@/entities/file-tree/api/service";
export { isSameOrDescendantPath, separatorOf } from "@/entities/file-tree/lib/path";
