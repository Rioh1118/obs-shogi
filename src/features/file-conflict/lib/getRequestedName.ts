import type { FileConflictState } from "@/features/file-conflict/model/types";

function basename(path: string): string {
  const normalized = path.replace(/[\\/]+$/, "");
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

/** 重複した名前を返す。名前を指定しない移動の場合は、移動する項目の名前を返す。 */
export function getRequestedName(conflict: FileConflictState): string {
  const req = conflict.request;

  switch (req.kind) {
    case "create_file":
      return req.options.fileName;
    case "import_file":
      return req.fileName;
    case "create_directory":
      return req.dirName;
    case "rename_file":
    case "rename_directory":
      return req.newName;
    case "move_file":
    case "move_directory":
      return req.newName ?? basename(req.path);
  }
}
