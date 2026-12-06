import type { MarkdownExportOptions, MarkdownImportOptions } from "@lexical/markdown";

export const LIVE_MARKDOWN_IMPORT_OPTIONS: MarkdownImportOptions = {
  shouldPreserveNewLines: true,
  punctuation: "cjk-friendly",
};

// lexical 0.54 の書き出しの既定（'strict-commonmark'）は、和文の句読点や括弧の隣の `**` の外側の文字を
// 文字参照に書き換える（`**角換わり。**&#27425;は`）。https://github.com/meta/lexical/pull/9735
export const LIVE_MARKDOWN_EXPORT_OPTIONS: MarkdownExportOptions = {
  shouldPreserveNewLines: true,
  punctuation: "cjk-friendly",
};
