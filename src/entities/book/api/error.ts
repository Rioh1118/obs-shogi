import type { BookError, BookErrorCode } from "@/entities/book/model/types";

const BOOK_ERROR_CODES = {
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

function isBookErrorCode(value: unknown): value is BookErrorCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BOOK_ERROR_CODES, value);
}

export function asBookError(error: unknown): BookError {
  const raw = error as Partial<BookError> | null | undefined;

  if (raw && typeof raw === "object" && typeof raw.message === "string") {
    return {
      code: isBookErrorCode(raw.code) ? raw.code : "unknown",
      message: raw.message,
      path: typeof raw.path === "string" ? raw.path : null,
    };
  }

  return { code: "unknown", message: String(error), path: null };
}
