// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { createEditor } from "lexical";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListItemNode, ListNode } from "@lexical/list";
import { $convertFromMarkdownString, $convertToMarkdownString } from "@lexical/markdown";
import { LIVE_MARKDOWN_TRANSFORMERS } from "@/shared/ui/live-markdown-note/model/transformers";
import {
  LIVE_MARKDOWN_EXPORT_OPTIONS,
  LIVE_MARKDOWN_IMPORT_OPTIONS,
} from "@/shared/ui/live-markdown-note/model/conversionOptions";

function roundTrip(markdown: string): string {
  const editor = createEditor({
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode],
    onError: (error) => {
      throw error;
    },
  });
  editor.update(
    () =>
      $convertFromMarkdownString(
        markdown,
        LIVE_MARKDOWN_TRANSFORMERS,
        undefined,
        LIVE_MARKDOWN_IMPORT_OPTIONS,
      ),
    { discrete: true },
  );
  return editor
    .getEditorState()
    .read(() =>
      $convertToMarkdownString(LIVE_MARKDOWN_TRANSFORMERS, undefined, LIVE_MARKDOWN_EXPORT_OPTIONS),
    );
}

describe("コメントの Markdown の往復", () => {
  test.each([
    ["指し手を並べた行", "☗７六歩\n☖３四歩"],
    ["段落の間の空行", "p1\n\np2"],
    ["行末の空白", "line  "],
    ["見出し", "# 見出し"],
    ["引用", "> 引用"],
    ["箇条", "- x\n- y"],
    ["番号つき箇条", "1. one\n2. two"],
    ["太字", "**太字**"],
    ["コード", "`code`"],
    ["書式でない記号", "a < b & c"],
    ["句点で終わる太字の後ろに続く文", "**角換わり。**次は"],
    ["括弧で囲んだ太字の後ろに続く文", "**「棒銀」**を指す"],
    ["文の中の記号で始まる太字", "これは**▲７六歩**です"],
  ])("%s は1往復で変わらない", (_name, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown);
  });

  test("`\\` は往復しても増えない", () => {
    expect(roundTrip("a\\b")).toBe("a\\b");
    expect(roundTrip(roundTrip("a\\b"))).toBe("a\\b");
  });

  test.each([
    ["*x*", "\\*x\\*"],
    ["~x~", "\\~x\\~"],
    ["a_b_c", "a\\_b\\_c"],
    ["__b__", "**b**"],
  ])("%s は1回目だけ %s に変わり、その後は変わらない", (markdown, settled) => {
    expect(roundTrip(markdown)).toBe(settled);
    expect(roundTrip(settled)).toBe(settled);
  });
});
