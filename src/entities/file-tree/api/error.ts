import type { VisibleTier } from "@/shared/lib/notification/types";
import type { FsError as RustFsError, FsErrorCode as RustFsErrorCode } from "@/shared/api/wire.gen";

type FsErrorSpec = {
  /**
   * 通知の種類。`warning` は、読み込み直すと復帰する可能性がある失敗である。`danger` は、
   * 読み込み直しても復帰しない失敗である
   */
  tier: Extract<VisibleTier, "warning" | "danger">;
  /**
   * 失敗を表示する場所。`nameInput` は、入力した名前を修正すると成功する失敗である。
   * `conflictDialog` は、名前の変更、移動、フォルダの作成では `FileConflictDialog` が処理する。
   * 棋譜の作成では、呼び出す側が、名前の入力欄の下に表示する
   */
  shownIn: "notice" | "nameInput" | "conflictDialog";
  /** ディスクの変更は完了していて、その後の処理が失敗した場合に真にする */
  committed?: true;
  /** 利用者に表示する文 */
  sentence: string;
};

/**
 * Rust が返さない種類。`kifu_format_unknown` は、TypeScript が判定する棋譜の形式の失敗である。
 * `config_write_failed` は、ファイルの操作の後に、別の Tauri コマンドで実行する設定の保存の失敗である
 */
type FrontendErrorCode = "kifu_format_unknown" | "config_write_failed";

/** 失敗の種類の一覧。Rust に種類を追加した場合は、この表に1行を追加する */
export const FS_ERRORS = {
  already_exists: {
    tier: "danger",
    shownIn: "conflictDialog",
    sentence: "同じ名前のものが既にあります",
  },
  not_found: {
    tier: "warning",
    shownIn: "notice",
    sentence: "見つかりません。ほかで移動または削除された可能性があります",
  },
  invalid_name_empty: {
    tier: "danger",
    shownIn: "nameInput",
    sentence: "名前を入力してください",
  },
  invalid_name_reserved: {
    tier: "danger",
    shownIn: "nameInput",
    sentence: "その名前は使えません",
  },
  invalid_name_separator: {
    tier: "danger",
    shownIn: "nameInput",
    sentence: "名前に / や \\ は使えません",
  },
  invalid_name_control: {
    tier: "danger",
    shownIn: "nameInput",
    sentence: "名前に使えない文字が含まれています",
  },
  invalid_name_character: {
    tier: "danger",
    shownIn: "nameInput",
    sentence: '名前に : * ? " < > | は使えません',
  },
  invalid_path: {
    tier: "danger",
    shownIn: "notice",
    sentence: "その場所は扱えません",
  },
  invalid_type: {
    tier: "danger",
    shownIn: "notice",
    sentence: "ファイルとフォルダを取り違えています",
  },
  invalid_extension: {
    tier: "danger",
    shownIn: "nameInput",
    sentence: "対応していない拡張子です",
  },
  extension_changed: {
    tier: "danger",
    shownIn: "nameInput",
    sentence: "拡張子は変えられません",
  },
  invalid_destination: {
    tier: "danger",
    shownIn: "notice",
    sentence: "その移動先には置けません",
  },
  unreadable_name: {
    tier: "danger",
    shownIn: "notice",
    sentence: "名前の文字コードを読めません。ほかのアプリで名前を変更してください",
  },
  root_not_deletable: {
    tier: "danger",
    shownIn: "notice",
    sentence: "ワークスペースそのものは削除できません",
  },
  kifu_conversion_failed: {
    tier: "danger",
    shownIn: "notice",
    sentence: "棋譜をこの形式に変換できませんでした",
  },
  permission_denied: {
    tier: "danger",
    shownIn: "notice",
    sentence: "権限がありません",
  },
  io: {
    tier: "warning",
    shownIn: "notice",
    sentence: "読み書きできませんでした",
  },
  kifu_format_unknown: {
    tier: "danger",
    shownIn: "notice",
    sentence: "対応していない棋譜の形式です",
  },
  kifu_parse_failed: {
    tier: "danger",
    shownIn: "notice",
    sentence: "棋譜を読み込めませんでした",
  },
  config_write_failed: {
    tier: "danger",
    shownIn: "notice",
    committed: true,
    sentence: "ディスク上の変更は済みましたが、アプリの設定に保存できませんでした",
  },
  unknown: {
    tier: "warning",
    shownIn: "notice",
    sentence: "原因が分かりませんでした",
  },
} as const satisfies Record<RustFsErrorCode | FrontendErrorCode, FsErrorSpec>;

export type FsErrorCode = keyof typeof FS_ERRORS;

function specOf(code: FsErrorCode): FsErrorSpec {
  return FS_ERRORS[code];
}

// TODO(#280): `FsError` は、棋譜の読み込みと書き込みの失敗も含む。名前と配置するディレクトリを、
// 内容に合わせて変更するかどうかを決定していない
export type FsError = Omit<RustFsError, "code"> & {
  code: FsErrorCode;
  /** 開発者向けの、失敗の原因の文 */
  cause?: string;
};

function isFsErrorCode(code: unknown): code is FsErrorCode {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(FS_ERRORS, code);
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
 * 同じ名前の項目がある失敗の場合に真を返す。名前の変更、移動、フォルダの作成では、
 * `FileConflictDialog` が失敗を表示する
 */
export function isResolvedByConflictDialog(code: FsErrorCode): boolean {
  return specOf(code).shownIn === "conflictDialog";
}

/** 入力した名前を修正すると成功する失敗の場合に真を返す */
export function isNameInputError(code: FsErrorCode): boolean {
  return specOf(code).shownIn === "nameInput";
}

export function fsErrorTier(code: FsErrorCode): FsErrorSpec["tier"] {
  return specOf(code).tier;
}

/** ディスクの変更は完了していて、その後の処理が失敗した場合に真を返す */
export function isOperationAlreadyCommitted(code: FsErrorCode): boolean {
  return specOf(code).committed === true;
}

/** 利用者に表示する文を返す */
export function describeFsError(code: FsErrorCode): string {
  return specOf(code).sentence;
}
