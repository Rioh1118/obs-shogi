import { useRef } from "react";
import { MessageSquareText } from "lucide-react";
import { useCommandHandlers, useCommandKey, withKey } from "@/entities/keybinding";
import {
  useCommentEditing,
  type CommentTarget,
} from "@/features/kifu-comment-note/model/useCommentEditing";
import FloatingNote from "@/shared/ui/floating-note/FloatingNote";
import LiveMarkdownNote from "@/shared/ui/live-markdown-note/LiveMarkdownNote";
import "@/features/kifu-comment-note/ui/KifuCommentNote.scss";

function NoteTitle({ tesuu }: { tesuu: number }) {
  return (
    <div className="kifu-comment-note__titlebar">
      <span className="kifu-comment-note__label">
        <MessageSquareText size={13} aria-hidden="true" />
        comment
      </span>
      <span className="kifu-comment-note__meta">{tesuu === 0 ? "開始" : `${tesuu}手`}</span>
    </div>
  );
}

function SaveError({ cause }: { cause: string }) {
  return (
    <>
      <span className="kifu-comment-note__errorHead">
        保存できませんでした。書いた本文はこのまま残っています。
      </span>
      <span className="kifu-comment-note__errorCause">{cause}</span>
      <span className="kifu-comment-note__errorHint">
        続けて書けば保存し直します。閉じると、この本文は失われます。
      </span>
    </>
  );
}

type Props = {
  /** 編集するコメントと、付箋の位置の基準にする要素。付箋を閉じている間は `null` */
  target: (CommentTarget & { anchorEl: HTMLElement }) | null;
  onClose: () => void;
};

/** 付箋を閉じた後も、コメントの保存を続ける。付箋を閉じている間も、マウントしておく。 */
export default function KifuCommentNote({ target, onClose }: Props) {
  const { session, changeText, requestClose } = useCommentEditing(target, onClose);
  const close = () => void requestClose();

  const rootRef = useRef<HTMLDivElement>(null);
  useCommandHandlers("commentNote", { "commentNote.close": { run: close } }, rootRef);
  const closeKey = useCommandKey("commentNote.close");

  if (!target || !session) return null;
  const { draft, progress } = session;

  return (
    <FloatingNote
      key={session.key}
      anchorEl={target.anchorEl}
      onClose={close}
      closeTitle={closeKey ? withKey("閉じる", closeKey) : undefined}
      title={<NoteTitle tesuu={target.cursor.tesuu} />}
    >
      <div className="kifu-comment-note__root" ref={rootRef}>
        <LiveMarkdownNote
          initialMarkdown={draft.text}
          placeholder="コメントを書く…  # 見出し / - リスト / > 引用"
          onMarkdownChange={changeText}
        />
        {/* VoiceOver は、文と同時に追加した `role="alert"` の要素を読み上げないので、要素を常に配置する。 */}
        <div className="kifu-comment-note__error" role="alert">
          {draft.error && <SaveError cause={draft.error} />}
        </div>
        {!draft.error && progress && (
          <div className="kifu-comment-note__status">
            {progress === "saving" ? "保存中" : "保存済み"}
          </div>
        )}
      </div>
    </FloatingNote>
  );
}
