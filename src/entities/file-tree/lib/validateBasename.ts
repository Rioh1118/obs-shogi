import { Err, Ok, type Result } from "@/shared/lib/result";
import { makeFsError, type FsError } from "@/entities/file-tree/api/error";

/**
 * ファイルまたはフォルダの名前を検査して、前後の空白を削除した名前を返す。使用できる名前かどうかの
 * 最終の判定は Rust が実行する
 */
export function validateBasename(name: string): Result<string, FsError> {
  const next = name.trim();

  if (!next) {
    return Err(makeFsError("invalid_name_empty", "name is empty"));
  }

  if (next === "." || next === "..") {
    return Err(makeFsError("invalid_name_reserved", "name is a reserved path segment"));
  }

  if (/[/\\]/.test(next)) {
    return Err(makeFsError("invalid_name_separator", "name contains a path separator"));
  }

  // Windows では、制御文字を名前に使用できない
  if (/\p{Cc}/u.test(next)) {
    return Err(makeFsError("invalid_name_control", "name contains a control character"));
  }

  // Windows では、これらの文字を名前に使用できない
  if (/[:*?"<>|]/.test(next)) {
    return Err(
      makeFsError("invalid_name_character", "name contains a character Windows does not allow"),
    );
  }

  return Ok(next);
}
