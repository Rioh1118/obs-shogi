import type { FileConflictRequest, FileConflictState } from "@/entities/file-tree";

/** 名前が重複した操作の、ダイアログに表示する内容。 */
export type ConflictDescription = {
  title: string;
  reason: string;
  submitLabel: string;
  action: string;
  noun: "ファイル" | "フォルダ";
  /** 重複した名前。名前を指定しない移動の場合は、移動する項目の名前 */
  requestedName: string;
  /** 名前の変更または移動をする項目のパス。作成とインポートの場合は `null` */
  source: string | null;
  destination: string;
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
    case "create_file":
      return {
        title: "同名のファイルが既に存在します",
        reason: "新しいファイルを作成しようとしましたが、保存先に同名の項目があります。",
        submitLabel: "名前を変更",
        action: "作成",
        noun: "ファイル",
        requestedName: request.options.fileName,
        source: null,
        destination: request.parentPath,
      };

    case "import_file":
      return {
        title: "同名のファイルが既に存在します",
        reason: "インポート先に同名のファイルがあります。名前を見直してもう一度保存してください。",
        submitLabel: "名前を変更",
        action: "インポート",
        noun: "ファイル",
        requestedName: request.fileName,
        source: null,
        destination: request.parentPath,
      };

    case "create_directory":
      return {
        title: "同名のフォルダが既に存在します",
        reason: "新しいフォルダを作成しようとしましたが、保存先に同名の項目があります。",
        submitLabel: "名前を変更",
        action: "フォルダ作成",
        noun: "フォルダ",
        requestedName: request.dirName,
        source: null,
        destination: request.parentPath,
      };

    case "rename_file":
    case "rename_directory": {
      const noun = request.kind === "rename_file" ? "ファイル" : "フォルダ";
      return {
        title: `変更先の${noun}名が既に使われています`,
        reason:
          "名前を変更しようとしましたが、変更先に同名の項目があります。別の名前を入力してください。",
        submitLabel: "名前を変更",
        action: "名前変更",
        noun,
        requestedName: request.newName,
        source: request.path,
        destination: dirName(request.path),
      };
    }

    case "move_file":
    case "move_directory": {
      const noun = request.kind === "move_file" ? "ファイル" : "フォルダ";
      return {
        title: `移動先に同名の${noun}が既に存在します`,
        reason: "移動先で名前が重複しています。別の名前を指定してそのまま移動できます。",
        submitLabel: "別名で移動",
        action: "移動",
        noun,
        requestedName: request.newName ?? baseName(request.path),
        source: request.path,
        destination: request.destDir,
      };
    }
  }
}

/** 名前の重複が発生した操作を識別するキーを返す。別の名前を入力して再び重複した場合は、キーは変わらない。 */
export function conflictKey({ request }: FileConflictState): string {
  switch (request.kind) {
    case "create_file":
    case "import_file":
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
