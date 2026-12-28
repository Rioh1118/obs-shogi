import type { MarkdownExportOptions, MarkdownImportOptions } from "@lexical/markdown";

export const LIVE_MARKDOWN_IMPORT_OPTIONS: MarkdownImportOptions = {
  shouldPreserveNewLines: true,
  punctuation: "cjk-friendly",
};

// Lexical の既定の `strict-commonmark` は、日本語の句読点と括弧の隣の `**` の外側の文字を、文字参照に変換する。
// https://github.com/meta/lexical/pull/9735
export const LIVE_MARKDOWN_EXPORT_OPTIONS: MarkdownExportOptions = {
  shouldPreserveNewLines: true,
  punctuation: "cjk-friendly",
};
