import type { BookError, BookErrorCode } from "@/shared/api/wire.gen";

const CODES = {
  not_found: true,
  permission_denied: true,
  invalid_type: true,
  invalid_path: true,
  unknown_extension: true,
  unsupported_format: true,
  invalid_content: true,
  too_large: true,
  invalid_handle: true,
  invalid_sfen: true,
  io: true,
  unknown: true,
} satisfies Record<BookErrorCode, true>;

const KNOWN_CODES: ReadonlySet<unknown> = new Set(Object.keys(CODES));

const isKnownCode = (value: unknown): value is BookErrorCode => KNOWN_CODES.has(value);

/**
 * Tauri コマンドの呼び出しで発生した値を `BookError` に変換する。`message` がない値と、定義されて
 * いない `code` は `unknown` にする
 */
export function asBookError(thrown: unknown): BookError {
  const { code, message, path } = (thrown ?? {}) as Partial<Record<keyof BookError, unknown>>;
  if (typeof thrown !== "object" || typeof message !== "string") {
    return { code: "unknown", message: String(thrown), path: null };
  }
  return {
    code: isKnownCode(code) ? code : "unknown",
    message,
    path: typeof path === "string" ? path : null,
  };
}
