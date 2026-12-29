import { useEffect } from "react";
import { COMMAND_PRIORITY_HIGH, KEY_ENTER_COMMAND, type EditorState } from "lexical";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListItemNode, ListNode } from "@lexical/list";
import { $convertFromMarkdownString, $convertToMarkdownString } from "@lexical/markdown";
import { LexicalComposer, type InitialConfigType } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { AutoFocusPlugin } from "@lexical/react/LexicalAutoFocusPlugin";

import { LIVE_MARKDOWN_TRANSFORMERS } from "@/shared/ui/live-markdown-note/model/transformers";
import {
  LIVE_MARKDOWN_EXPORT_OPTIONS,
  LIVE_MARKDOWN_IMPORT_OPTIONS,
} from "@/shared/ui/live-markdown-note/model/conversionOptions";
import { liveMarkdownTheme } from "@/shared/ui/live-markdown-note/model/theme";
import "@/shared/ui/live-markdown-note/LiveMarkdownNote.scss";

function editorConfig(markdown: string): InitialConfigType {
  return {
    namespace: "ObsShogiLiveMarkdownNote",
    theme: liveMarkdownTheme,
    onError: (error) => console.error("[LiveMarkdownNote]", error),
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode],
    editorState: () => {
      if (!markdown.trim()) return;
      $convertFromMarkdownString(
        markdown,
        LIVE_MARKDOWN_TRANSFORMERS,
        undefined,
        LIVE_MARKDOWN_IMPORT_OPTIONS,
      );
    },
  };
}

function markdownOf(editorState: EditorState): string {
  return editorState.read(() =>
    $convertToMarkdownString(LIVE_MARKDOWN_TRANSFORMERS, undefined, LIVE_MARKDOWN_EXPORT_OPTIONS),
  );
}

// `@lexical/rich-text` は、⌘ または Ctrl と同時に押した Enter も、改行として処理する。WebKit ではない環境では、
// `preventDefault` も呼び出す（パッケージの `LexicalRichText.dev.js` の、`KEY_ENTER_COMMAND` の処理）。このキーは、
// 付箋を閉じる割り当てが使用する。
function ModifiedEnterPassThrough() {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (event) => event !== null && (event.metaKey || event.ctrlKey),
        COMMAND_PRIORITY_HIGH,
      ),
    [editor],
  );
  return null;
}

type Props = {
  /** マウントした時点の値だけを使用する。別の本文を編集する場合は、`key` を変更する。 */
  initialMarkdown: string;
  placeholder: string;
  onMarkdownChange: (markdown: string) => void;
};

export default function LiveMarkdownNote({
  initialMarkdown,
  placeholder,
  onMarkdownChange,
}: Props) {
  return (
    <div className="live-md">
      <LexicalComposer initialConfig={editorConfig(initialMarkdown)}>
        <div className="live-md__shell">
          <RichTextPlugin
            contentEditable={<ContentEditable className="live-md__editor" spellCheck={false} />}
            placeholder={<div className="live-md__placeholder">{placeholder}</div>}
            ErrorBoundary={LexicalErrorBoundary}
          />

          <HistoryPlugin />
          <ModifiedEnterPassThrough />
          <ListPlugin />
          <MarkdownShortcutPlugin transformers={LIVE_MARKDOWN_TRANSFORMERS} />
          <AutoFocusPlugin />
          <OnChangePlugin
            ignoreSelectionChange
            onChange={(editorState) => onMarkdownChange(markdownOf(editorState))}
          />
        </div>
      </LexicalComposer>
    </div>
  );
}
