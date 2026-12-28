import type { FileConflictState } from "@/features/file-conflict/model/types";

/** 名前の重複が発生した操作を識別するキーを返す。別の名前を入力して再び重複した場合は、キーは変わらない。 */
export function getConflictSessionKey(conflict: FileConflictState): string {
  const req = conflict.request;

  switch (req.kind) {
    case "create_file":
    case "import_file":
    case "create_directory":
      return `${req.kind}:${req.parentPath}`;
    case "rename_file":
    case "rename_directory":
      return `${req.kind}:${req.path}`;
    case "move_file":
    case "move_directory":
      return `${req.kind}:${req.path}:${req.destDir}`;
  }
}
