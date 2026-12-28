import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { useGame } from "@/entities/game";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { useCommandHandlers } from "@/entities/keybinding";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import { editorTextToLines, linesToEditorText } from "@/entities/kifu/lib/comment";
import { faceKey } from "@/features/kifu-comment-note/lib/faceKey";
import { unsavedDraftNotice } from "@/features/kifu-comment-note/lib/unsavedDraftNotice";
import { copyText } from "@/shared/api/clipboard/copyText";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import FloatingNote from "@/shared/ui/floating-note/FloatingNote";
import LiveMarkdownNote from "@/shared/ui/live-markdown-note/LiveMarkdownNote";
import "@/features/kifu-comment-note/ui/KifuCommentNote.scss";
import { useUnsavedInput } from "@/shared/lib/pendingWork";

type Props = {
  open: boolean;
  cursor: CursorPath | null;
  /** `cursor` の棋譜を盤に表示した時点の `boardSeq`。保存する時点の値と異なる場合は、保存しない */
  boardSeq: number | null;
  anchorEl: HTMLElement | null;
  onClose: () => void;
};

type Face = { key: string; cursor: CursorPath; boardSeq: number; keptLines: readonly string[] };

type Editing = {
  face: Face;
  draft: string;
  baseText: string;
  error: string | null;
  failureShown: boolean;
};

export default function KifuCommentNote({ open, cursor, boardSeq, anchorEl, onClose }: Props) {
  const { state, getCommentsByCursor, setCommentsByCursor, isHiddenCommentLine } = useGame();
  const { notify } = useNotify();

  const [status, setStatus] = useState<{ key: string; kind: "saving" | "saved" } | null>(null);

  const source = useMemo(() => {
    const lines = cursor ? getCommentsByCursor(cursor) : [];
    return {
      text: linesToEditorText(lines.filter((line) => !isHiddenCommentLine(line))),
      keptLines: lines.filter(isHiddenCommentLine),
    };
  }, [cursor, getCommentsByCursor, isHiddenCommentLine]);
  const sourceText = source.text;

  const face = useMemo<Face | null>(
    () =>
      open && cursor && boardSeq !== null
        ? { key: faceKey(cursor, boardSeq), cursor, boardSeq, keptLines: source.keptLines }
        : null,
    [open, cursor, boardSeq, source.keptLines],
  );

  // Lexical の `LexicalComposer` は、マウントした時点だけで `initialConfig` を読み取る。編集する本文を、エディタの `key` と同じ描画の中で変更する。
  const [editing, setEditing] = useState<Editing | null>(null);
  if (face) {
    if (editing?.face.key !== face.key) {
      setEditing({
        face,
        draft: sourceText,
        baseText: sourceText,
        error: null,
        failureShown: false,
      });
    }
  } else if (editing) {
    setEditing(null);
  }

  const dirty = editing != null && editing.draft !== editing.baseText;
  useUnsavedInput(dirty ? "コメントの書きかけ" : null);

  const commitRef = useRef({ setCommentsByCursor, boardSeq: state.boardSeq });
  commitRef.current = { setCommentsByCursor, boardSeq: state.boardSeq };

  const chainRef = useRef<Promise<unknown>>(Promise.resolve());

  const faceRef = useRef<Face | null>(null);
  const mountedRef = useRef(true);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastWrittenTextByFaceKey = useRef(new Map<string, string>());

  const save = useCallback(
    (target: Face, text: string, baseAtFire: string): Promise<"saved" | "failed" | "skipped"> => {
      const saveOnce = async (): Promise<"saved" | "failed" | "skipped"> => {
        const showing = () => mountedRef.current && faceRef.current?.key === target.key;

        if (target.boardSeq !== commitRef.current.boardSeq) {
          const msg = "棋譜が切り替わったので保存できませんでした";
          if (showing())
            setEditing((e) =>
              e && e.face.key === target.key ? { ...e, error: msg, failureShown: true } : e,
            );
          return "skipped";
        }

        setStatus({ key: target.key, kind: "saving" });
        try {
          const res = await commitRef.current.setCommentsByCursor(target.cursor, [
            ...target.keptLines,
            ...editorTextToLines(text),
          ]);

          if (!res.success) {
            if (showing())
              setEditing((e) => {
                if (!e || e.face.key !== target.key) return e;
                const base = e.baseText === baseAtFire ? e : { ...e, baseText: baseAtFire };
                if (base === e && e.error === res.error && e.failureShown) return e;
                return { ...base, error: res.error, failureShown: true };
              });
            return "failed";
          }

          lastWrittenTextByFaceKey.current.set(target.key, text);
          if (showing()) {
            setEditing((e) =>
              e && e.face.key === target.key
                ? { ...e, baseText: text, error: null, failureShown: false }
                : e,
            );
            setStatus({ key: target.key, kind: "saved" });
            flashTimerRef.current = setTimeout(
              () => setStatus((s) => (s?.key === target.key && s.kind === "saved" ? null : s)),
              1200,
            );
          }
          return "saved";
        } finally {
          setStatus((s) => (s?.key === target.key && s.kind === "saving" ? null : s));
        }
      };

      const next = chainRef.current.then(saveOnce, saveOnce);
      chainRef.current = next;
      return next;
    },
    [],
  );

  const leavingRef = useRef<Editing | null>(null);
  useEffect(() => {
    const prev = leavingRef.current;
    leavingRef.current = editing;
    faceRef.current = editing?.face ?? null;

    if (!prev || prev.face.key === editing?.face.key) return;

    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    setStatus(null);

    if (prev.draft === prev.baseText) return;
    void save(prev.face, prev.draft, prev.baseText).then((result) => {
      const written = lastWrittenTextByFaceKey.current.get(prev.face.key) === prev.draft;
      lastWrittenTextByFaceKey.current.delete(prev.face.key);
      if (result !== "saved" && !written)
        notify(unsavedDraftNotice(prev.face.cursor, prev.draft, copyText));
    });
  }, [editing, save, notify]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dirty || !editing) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      return;
    }

    const target = editing.face;
    const text = editing.draft;
    const base = editing.baseText;
    autoSaveTimerRef.current = setTimeout(() => void save(target, text, base), 900);
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [editing?.face.key, editing?.draft, dirty]); // eslint-disable-line react-hooks/exhaustive-deps -- `editing` を追加すると、保存の失敗を反映するたびにタイマーを開始して、書き込めない棋譜への保存を繰り返す

  const handleRequestClose = useCallback(async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    if (editing && dirty) {
      const target = editing;

      const result = await save(target.face, target.draft, target.baseText);
      if (result !== "saved" && !target.failureShown) return;

      if (faceRef.current?.key !== target.face.key) return;

      if (result !== "saved") {
        const settled = { ...target, draft: target.baseText, error: null };
        leavingRef.current = settled;
        setEditing(settled);
      }
    }
    onClose();
  }, [editing, dirty, save, onClose]);

  useCommandHandlers(
    "commentNote",
    { "commentNote.close": { run: () => void handleRequestClose() } },
    rootRef,
  );
  const closeKey = useCommandKey("commentNote.close");

  const onMarkdownChange = useCallback((text: string) => {
    setEditing((e) => (e ? { ...e, draft: text } : e));
  }, []);

  const moveLabel = cursor ? (cursor.tesuu === 0 ? "開始" : `${cursor.tesuu}手`) : "コメント";
  const saveError = editing?.error ?? null;
  const showStatus = editing && status?.key === editing.face.key ? status.kind : null;

  const title = (
    <div className="kifu-comment-note__titlebar">
      <span className="kifu-comment-note__label">
        <MessageSquareText size={13} aria-hidden="true" />
        comment
      </span>
      <span className="kifu-comment-note__meta">{moveLabel}</span>
    </div>
  );

  return (
    <FloatingNote
      open={open}
      anchorEl={anchorEl}
      onClose={() => void handleRequestClose()}
      closeTitle={closeKey ? withKey("閉じる", closeKey) : undefined}
      title={title}
      width={400}
      className="kifu-comment-note"
    >
      <div className="kifu-comment-note__root" ref={rootRef}>
        {editing && (
          <LiveMarkdownNote
            key={editing.face.key}
            initialMarkdown={editing.draft}
            placeholder="コメントを書く…  # 見出し / - リスト / > 引用"
            onMarkdownChange={onMarkdownChange}
          />
        )}
        {/* VoiceOver は、文と同時に追加した `role="alert"` の要素を読み上げないので、要素を常に配置する。 */}
        <div className="kifu-comment-note__error" role="alert">
          {saveError && (
            <>
              <span className="kifu-comment-note__errorHead">
                保存できませんでした。書いた本文はこのまま残っています。
              </span>
              <span className="kifu-comment-note__errorCause">{saveError}</span>
              <span className="kifu-comment-note__errorHint">
                続けて書けば保存し直します。閉じると、この本文は失われます。
              </span>
            </>
          )}
        </div>
        {!saveError && showStatus && (
          <div className="kifu-comment-note__status">
            {showStatus === "saving" ? "保存中" : "保存済み"}
          </div>
        )}
      </div>
    </FloatingNote>
  );
}
