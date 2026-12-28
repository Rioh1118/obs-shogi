import type { FileConflictRequest } from "@/entities/file-tree";

/** 名前の重複が、モーダルのフォームからの操作で発生したかどうかを返す。`false` はファイルツリーからの操作を示す。 */
export function isRaisedFromModal(request: FileConflictRequest): boolean {
  switch (request.kind) {
    case "create_file":
    case "import_file":
      return true;

    case "create_directory":
    case "rename_file":
    case "rename_directory":
    case "move_file":
    case "move_directory":
      return false;
  }
}
