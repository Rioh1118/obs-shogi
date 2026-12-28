import { useEffect, useMemo } from "react";
import { COMMAND_PRIORITY_HIGH, KEY_ENTER_COMMAND } from "lexical";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListItemNode, ListNode } from "@lexical/list";
import { $convertFromMarkdownString, $convertToMarkdownString } from "@lexical/markdown";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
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

type Props = {
  initialMarkdown?: string;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  onMarkdownChange?: (markdown: string) => void;
};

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

function Placeholder({ text }: { text: string }) {
  return <div className="live-md__placeholder">{text}</div>;
}

export default function LiveMarkdownNote({
  initialMarkdown = "",
  placeholder = "",
  autoFocus = true,
  className,
  onMarkdownChange,
}: Props) {
  const initialConfig = useMemo(
    () => ({
      namespace: "ObsShogiLiveMarkdownNote",
      theme: liveMarkdownTheme,
      onError(error: Error) {
        console.error("[LiveMarkdownNote]", error);
      },
      nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode],
      editorState: () => {
        if (!initialMarkdown.trim()) return;
        $convertFromMarkdownString(
          initialMarkdown,
          LIVE_MARKDOWN_TRANSFORMERS,
          undefined,
          LIVE_MARKDOWN_IMPORT_OPTIONS,
        );
      },
    }),
    [initialMarkdown],
  );

  return (
    <div className={["live-md", className ?? ""].filter(Boolean).join(" ")}>
      <LexicalComposer initialConfig={initialConfig}>
        <div className="live-md__shell">
          <RichTextPlugin
            contentEditable={<ContentEditable className="live-md__editor" spellCheck={false} />}
            placeholder={<Placeholder text={placeholder} />}
            ErrorBoundary={LexicalErrorBoundary}
          />

          <HistoryPlugin />
          <ModifiedEnterPassThrough />
          <ListPlugin />
          <MarkdownShortcutPlugin transformers={LIVE_MARKDOWN_TRANSFORMERS} />
          {autoFocus && <AutoFocusPlugin />}

          <OnChangePlugin
            ignoreSelectionChange
            onChange={(editorState) => {
              editorState.read(() => {
                const markdown = $convertToMarkdownString(
                  LIVE_MARKDOWN_TRANSFORMERS,
                  undefined,
                  LIVE_MARKDOWN_EXPORT_OPTIONS,
                );
                onMarkdownChange?.(markdown);
              });
            }}
          />
        </div>
      </LexicalComposer>
    </div>
  );
}
