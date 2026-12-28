import type { FsError } from "@/entities/file-tree";
import type { FileConflictState } from "@/entities/file-tree";
import type { AsyncResult } from "@/shared/lib/result";

export type { FileConflictState };

export type ConflictKind = "file" | "directory";

export type ConflictCopy = {
  title: string;
  description: string;
  cancelLabel: string;
  renameLabel: string;
};

export type FileConflictDialogProps = {
  conflict: FileConflictState | null;
  onCancel: () => void;
  /** 入力した名前で操作を再実行する。失敗はダイアログの中に表示する */
  onSubmitRename: (nextName: string) => AsyncResult<void, FsError>;
};
