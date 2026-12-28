import type { FileConflictState } from "@/features/file-conflict/model/types";
import type { ConflictKind } from "@/features/file-conflict/model/types";

export function getConflictKind(request: FileConflictState["request"]): ConflictKind {
  switch (request.kind) {
    case "create_directory":
    case "rename_directory":
    case "move_directory":
      return "directory";
    case "create_file":
    case "import_file":
    case "rename_file":
    case "move_file":
      return "file";
  }
}
