import type { VisibleTier } from "@/shared/lib/notification/types";

export type FsErrorCode =
  | "already_exists"
  | "not_found"
  | "invalid_name_empty"
  | "invalid_name_reserved"
  | "invalid_name_separator"
  | "invalid_name_control"
  | "invalid_name_character"
  | "invalid_path"
  | "invalid_type"
  | "invalid_extension"
  | "extension_changed"
  | "invalid_destination"
  | "unreadable_name"
  | "root_not_deletable"
  | "kifu_conversion_failed"
  | "permission_denied"
  | "io"
  | "kifu_format_unknown"
  | "kifu_parse_failed"
  | "config_write_failed"
  | "unknown";

// TODO(#280): `FsError` は、棋譜の読み込みと書き込みの失敗も含む。名前と配置するディレクトリを、
// 内容に合わせて変更するかどうかを決定していない
export type FsError = {
  code: FsErrorCode;
  /** 開発者向けの文。`FsErrorView` の「技術的な詳細」だけに表示する。利用者向けの文は `describeFsError` が返す */
  message: string;
  /** 失敗したファイルまたはフォルダのパス。失敗の種類によっては、値がない */
  path?: string | null;
  /** `already_exists` の場合の、同じ名前の項目のパス */
  existingPath?: string | null;
  cause?: string;
};

/** 全部の `FsErrorCode` の一覧 */
export const FS_ERROR_CODES = {
  already_exists: true,
  not_found: true,
  invalid_name_empty: true,
  invalid_name_reserved: true,
  invalid_name_separator: true,
  invalid_name_control: true,
  invalid_name_character: true,
  invalid_path: true,
  invalid_type: true,
  invalid_extension: true,
  extension_changed: true,
  invalid_destination: true,
  unreadable_name: true,
  root_not_deletable: true,
  kifu_conversion_failed: true,
  permission_denied: true,
  io: true,
  kifu_format_unknown: true,
  kifu_parse_failed: true,
  config_write_failed: true,
  unknown: true,
} satisfies Record<FsErrorCode, true>;

function isFsErrorCode(code: unknown): code is FsErrorCode {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(FS_ERROR_CODES, code);
}

/**
 * 例外と、Tauri コマンドの reject の値を、`FsError` に変換する。種類を判定できない場合は、`code` を
 * `unknown` にして、読み取れた値を残す
 */
export function asFsError(error: unknown): FsError {
  const e = error as Partial<FsError> | null | undefined;
  if (e && typeof e.message === "string" && isFsErrorCode(e.code)) {
    return e as FsError;
  }

  if (typeof e === "object" && e !== null) {
    return {
      code: "unknown",
      message: typeof e.message === "string" ? e.message : describeShape(e),
      path: typeof e.path === "string" ? e.path : undefined,
      existingPath: typeof e.existingPath === "string" ? e.existingPath : undefined,
      cause: typeof e.code === "string" ? `未知の code: ${e.code}` : undefined,
    };
  }

  return makeFsError("unknown", String(error));
}

function describeShape(value: object): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function makeFsError(code: FsErrorCode, message: string, path?: string): FsError {
  return { code, message, path };
}

/**
 * 同じ名前がある場合のダイアログ（`FileConflictDialog`）が処理する失敗の場合に真を返す。真の
 * 場合は、呼び出す側は失敗を表示しない
 */
export function isResolvedByConflictDialog(code: FsErrorCode): boolean {
  return code === "already_exists";
}

/** 入力した名前を修正すると成功する失敗の場合に真を返す */
export function isNameInputError(code: FsErrorCode): boolean {
  switch (code) {
    case "invalid_name_empty":
    case "invalid_name_reserved":
    case "invalid_name_separator":
    case "invalid_name_control":
    case "invalid_name_character":
    case "invalid_extension":
    case "extension_changed":
      return true;

    case "already_exists":
    case "not_found":
    case "invalid_path":
    case "invalid_type":
    case "invalid_destination":
    case "unreadable_name":
    case "root_not_deletable":
    case "kifu_conversion_failed":
    case "permission_denied":
    case "io":
    case "kifu_format_unknown":
    case "kifu_parse_failed":
    case "config_write_failed":
    case "unknown":
      return false;
  }
}

/**
 * 通知の種類を返す。`warning` は、読み込み直すと復帰する可能性がある失敗である。`danger` は、
 * 読み込み直しても復帰しない失敗である
 */
export function fsErrorTier(code: FsErrorCode): Extract<VisibleTier, "warning" | "danger"> {
  switch (code) {
    case "io":
    case "unknown":
      return "warning";

    case "not_found":
      return "warning";

    case "permission_denied":
    case "already_exists":
    case "invalid_name_empty":
    case "invalid_name_reserved":
    case "invalid_name_separator":
    case "invalid_name_control":
    case "invalid_name_character":
    case "invalid_path":
    case "invalid_type":
    case "invalid_extension":
    case "extension_changed":
    case "invalid_destination":
    case "unreadable_name":
    case "root_not_deletable":
    case "kifu_conversion_failed":
    case "kifu_format_unknown":
    case "kifu_parse_failed":
    case "config_write_failed":
      return "danger";
  }
}

/** ディスクの変更は完了していて、その後の処理が失敗した場合に真を返す */
export function isOperationAlreadyCommitted(code: FsErrorCode): boolean {
  switch (code) {
    case "config_write_failed":
      return true;

    case "already_exists":
    case "not_found":
    case "invalid_name_empty":
    case "invalid_name_reserved":
    case "invalid_name_separator":
    case "invalid_name_control":
    case "invalid_name_character":
    case "invalid_path":
    case "invalid_type":
    case "invalid_extension":
    case "extension_changed":
    case "invalid_destination":
    case "unreadable_name":
    case "root_not_deletable":
    case "kifu_conversion_failed":
    case "permission_denied":
    case "io":
    case "kifu_format_unknown":
    case "kifu_parse_failed":
    case "unknown":
      return false;
  }
}

/** 利用者に表示する文を返す */
export function describeFsError(code: FsErrorCode): string {
  switch (code) {
    case "already_exists":
      return "同じ名前のものが既にあります";
    case "not_found":
      return "見つかりません。ほかで移動または削除された可能性があります";
    case "invalid_name_empty":
      return "名前を入力してください";
    case "invalid_name_reserved":
      return "その名前は使えません";
    case "invalid_name_separator":
      return "名前に / や \\ は使えません";
    case "invalid_name_control":
      return "名前に使えない文字が含まれています";
    case "invalid_name_character":
      return '名前に : * ? " < > | は使えません';
    case "invalid_path":
      return "その場所は扱えません";
    case "invalid_type":
      return "ファイルとフォルダを取り違えています";
    case "invalid_extension":
      return "対応していない拡張子です";
    case "extension_changed":
      return "拡張子は変えられません";
    case "invalid_destination":
      return "その移動先には置けません";
    case "unreadable_name":
      return "名前の文字コードを読めません。ほかのアプリで名前を変更してください";
    case "root_not_deletable":
      return "ワークスペースそのものは削除できません";
    case "kifu_conversion_failed":
      return "棋譜をこの形式に変換できませんでした";
    case "permission_denied":
      return "権限がありません";
    case "io":
      return "読み書きに失敗しました";
    case "kifu_format_unknown":
      return "対応していない棋譜の形式です";
    case "kifu_parse_failed":
      return "棋譜を読み込めませんでした";
    case "config_write_failed":
      return "ディスク上の変更は済みましたが、アプリの設定に保存できませんでした";
    case "unknown":
      return "原因が分かりませんでした";
  }
}
