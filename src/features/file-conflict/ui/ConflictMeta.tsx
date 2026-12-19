import type { FileConflictState } from "@/features/file-conflict/model/types";
import { getConflictKind } from "@/features/file-conflict/lib/getConflictKind";
import { getRequestedName } from "@/features/file-conflict/lib/getRequestedName";

import SoftBreakText from "@/shared/ui/SoftBreakText";
import "@/features/file-conflict/ui/FileConflictDialog.scss";

function dirname(path: string): string {
  const normalized = path.replace(/[\\/]+$/, "");
  const idx = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  return idx >= 0 ? normalized.slice(0, idx) : "";
}

function getActionLabel(conflict: FileConflictState): string {
  switch (conflict.request.kind) {
    case "create_file":
      return "作成";
    case "import_file":
      return "インポート";
    case "create_directory":
      return "フォルダ作成";
    case "rename_file":
    case "rename_directory":
      return "名前変更";
    case "move_file":
    case "move_directory":
      return "移動";
  }
}

function getDestinationLabel(conflict: FileConflictState): string {
  const req = conflict.request;
  switch (req.kind) {
    case "create_file":
    case "import_file":
    case "create_directory":
      return req.parentPath;
    case "move_file":
    case "move_directory":
      return req.destDir;
    case "rename_file":
    case "rename_directory":
      return dirname(req.path);
  }
}

function getSourceLabel(conflict: FileConflictState): string | null {
  const req = conflict.request;
  switch (req.kind) {
    case "rename_file":
    case "rename_directory":
    case "move_file":
    case "move_directory":
      return req.path;
    default:
      return null;
  }
}

function ConflictMeta({ conflict }: { conflict: FileConflictState }) {
  const kind = getConflictKind(conflict.request);
  const requestedName = getRequestedName(conflict);
  const source = getSourceLabel(conflict);
  const destination = getDestinationLabel(conflict);
  const existing = conflict.error.existingPath ?? conflict.error.path ?? null;

  return (
    <dl className="file-conflict__meta">
      <dt className="file-conflict__label">操作</dt>
      <dd className="file-conflict__value">{getActionLabel(conflict)}</dd>

      <dt className="file-conflict__label">種別</dt>
      <dd className="file-conflict__value">{kind === "file" ? "ファイル" : "フォルダ"}</dd>

      <dt className="file-conflict__label">入力した名前</dt>
      <dd className="file-conflict__value">{requestedName}</dd>

      {source && (
        <>
          <dt className="file-conflict__label">元の項目</dt>
          <dd className="file-conflict__path">
            <SoftBreakText text={source} />
          </dd>
        </>
      )}

      {destination !== "" && (
        <>
          <dt className="file-conflict__label">保存先 / 移動先</dt>
          <dd className="file-conflict__path">
            <SoftBreakText text={destination} />
          </dd>
        </>
      )}

      {existing && (
        <>
          <dt className="file-conflict__label">既に存在する項目</dt>
          <dd className="file-conflict__path">
            <SoftBreakText text={existing} />
          </dd>
        </>
      )}
    </dl>
  );
}

export default ConflictMeta;
