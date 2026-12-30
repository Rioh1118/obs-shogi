import type { FileConflictRequest, FileConflictState } from "@/entities/file-tree";

/** 名前が重複した操作の、ダイアログに表示する内容。 */
export type ConflictDescription = {
  title: string;
  /** 別の名前で実行した場合の結果 */
  outcome: string;
  submitLabel: string;
  /** 重複した名前。名前を指定しない移動の場合は、移動する項目の名前 */
  requestedName: string;
  placeLabel: "場所" | "移動先";
  /** 同じ名前の項目があるフォルダのパス */
  place: string;
};

const TRAILING_SEPARATORS = /[\\/]+$/;

function baseName(path: string): string {
  return path.replace(TRAILING_SEPARATORS, "").split(/[\\/]/).pop() ?? path;
}

function dirName(path: string): string {
  const trimmed = path.replace(TRAILING_SEPARATORS, "");
  return trimmed.slice(0, Math.max(0, trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")));
}

export function describeConflict(request: FileConflictRequest): ConflictDescription {
  switch (request.kind) {
    case "create_directory":
      return {
        title: `「${request.dirName}」は既にあります`,
        outcome: "別の名前でフォルダを作成します。既にあるフォルダは変わりません。",
        submitLabel: "この名前で作成",
        requestedName: request.dirName,
        placeLabel: "場所",
        place: request.parentPath,
      };

    case "rename_file":
    case "rename_directory": {
      const noun = request.kind === "rename_file" ? "棋譜" : "フォルダ";
      return {
        title: `「${request.newName}」は既にあります`,
        outcome: `「${baseName(request.path)}」を、別の名前に変更します。既にある${noun}は変わりません。`,
        submitLabel: "この名前に変更",
        requestedName: request.newName,
        placeLabel: "場所",
        place: dirName(request.path),
      };
    }

    case "move_file":
    case "move_directory": {
      const noun = request.kind === "move_file" ? "棋譜" : "フォルダ";
      const requestedName = request.newName ?? baseName(request.path);
      return {
        title: `「${requestedName}」は移動先にもあります`,
        outcome: `別の名前を付けて移動します。移動先の${noun}は変わりません。`,
        submitLabel: "この名前で移動",
        requestedName,
        placeLabel: "移動先",
        place: request.destDir,
      };
    }
  }
}

/** 名前の重複が発生した操作を識別するキーを返す。別の名前を入力して再び重複した場合は、キーは変わらない。 */
export function conflictKey({ request }: FileConflictState): string {
  switch (request.kind) {
    case "create_directory":
      return `${request.kind}:${request.parentPath}`;
    case "rename_file":
    case "rename_directory":
      return `${request.kind}:${request.path}`;
    case "move_file":
    case "move_directory":
      return `${request.kind}:${request.path}:${request.destDir}`;
  }
}
