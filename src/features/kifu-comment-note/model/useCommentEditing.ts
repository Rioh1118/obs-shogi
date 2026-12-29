import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useGame } from "@/entities/game";
import { editorTextToLines, linesToEditorText } from "@/entities/kifu/lib/comment";
import { cursorKey, type CursorPath } from "@/entities/kifu/model/cursor";
import {
  draftAfterFailure,
  draftAfterSave,
  isUnsaved,
  newDraft,
  type CommentDraft,
} from "@/features/kifu-comment-note/lib/commentDraft";
import { unsavedDraftNotice } from "@/features/kifu-comment-note/lib/unsavedDraftNotice";
import { copyText } from "@/shared/api/clipboard/copyText";
import { useNotify } from "@/shared/lib/notification/useNotifications";
import { useUnsavedInput } from "@/shared/lib/pendingWork";

const AUTO_SAVE_DELAY_MS = 900;
const SAVED_LABEL_MS = 1200;

export type CommentTarget = {
  cursor: CursorPath;
  /** `cursor` の棋譜を盤に表示した時点の `boardSeq`。保存する時点の値と異なる場合は、保存しない */
  boardSeq: number;
};

type Session = {
  key: string;
  target: CommentTarget;
  /** 本文に表示しないコメントの行。保存する時点で、本文の前に戻す */
  hiddenLines: readonly string[];
  draft: CommentDraft;
  progress: "saving" | "saved" | null;
};

function sessionKey({ cursor, boardSeq }: CommentTarget): string {
  return `${boardSeq}:${cursorKey(cursor)}`;
}

/**
 * `target` のコメントを編集する。入力が停止すると自動で保存する。`target` が変わった場合と、アンマウントした場合は、
 * 保存していない本文を元の指し手に保存する。
 *
 * 付箋を閉じた後も保存を続けるので、付箋を開いていない間も、このフックを使用するコンポーネントをマウントしておく。
 */
export function useCommentEditing(target: CommentTarget | null, onClose: () => void) {
  const { getCommentsByCursor, setCommentsByCursor, isCurrentBoardSeq, isHiddenCommentLine } =
    useGame();
  const { notify } = useNotify();

  const [session, setSession] = useState<Session | null>(null);
  const lastSaves = useRef(new Map<string, { text: string; isSaved: Promise<boolean> }>());
  const shownSession = useRef<Session | null>(null);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const openSession = (opened: CommentTarget): Session => {
    const lines = getCommentsByCursor(opened.cursor);
    return {
      key: sessionKey(opened),
      target: opened,
      hiddenLines: lines.filter(isHiddenCommentLine),
      draft: newDraft(linesToEditorText(lines.filter((line) => !isHiddenCommentLine(line)))),
      progress: null,
    };
  };

  const key = target && sessionKey(target);
  if (key !== (session?.key ?? null)) setSession(target && openSession(target));

  const write = useCallback(
    async ({ key, target, hiddenLines, draft }: Session): Promise<boolean> => {
      const update = (change: (current: Session) => Partial<Session>) =>
        setSession((s) => (s?.key === key ? { ...s, ...change(s) } : s));

      if (!isCurrentBoardSeq(target.boardSeq)) {
        const error = "棋譜が切り替わったので保存できませんでした";
        update((s) => ({ draft: { ...s.draft, error } }));
        return false;
      }

      update(() => ({ progress: "saving" }));
      const lines = [...hiddenLines, ...editorTextToLines(draft.text)];
      const result = await setCommentsByCursor(target.cursor, lines);

      if (!result.success) {
        update((s) => ({
          progress: null,
          draft: draftAfterFailure(s.draft, result.error, draft.savedText),
        }));
        return false;
      }

      const isLast = lastSaves.current.get(key)?.text === draft.text;
      update((s) => ({
        progress: isLast ? "saved" : s.progress,
        draft: draftAfterSave(s.draft, draft.text),
      }));
      return true;
    },
    [isCurrentBoardSeq, setCommentsByCursor],
  );

  /** 同じ本文の保存を実行中の場合は、もう一度書き込まないで、実行中の保存の結果を返す。 */
  const save = useCallback(
    (saved: Session): Promise<boolean> => {
      const { key, draft } = saved;
      const last = lastSaves.current.get(key);
      if (last?.text === draft.text) return last.isSaved;

      const started = { text: draft.text, isSaved: write(saved) };
      lastSaves.current.set(key, started);
      void started.isSaved.then((isSaved) => {
        if (!isSaved && lastSaves.current.get(key) === started) lastSaves.current.delete(key);
      });
      return started.isSaved;
    },
    [write],
  );

  const leave = useEffectEvent((left: Session) => {
    if (isUnsaved(left.draft)) {
      void save(left).then((isSaved) => {
        if (!isSaved) notify(unsavedDraftNotice(left.target.cursor, left.draft.text, copyText));
      });
    }
    lastSaves.current.delete(left.key);
  });
  useEffect(() => {
    const left = shownSession.current;
    shownSession.current = session;
    if (left && left.key !== session?.key) leave(left);
  }, [session]);
  useEffect(
    () => () => {
      if (shownSession.current) leave(shownSession.current);
    },
    [],
  );

  const hasUnsaved = session !== null && isUnsaved(session.draft);
  useUnsavedInput(hasUnsaved ? "コメントの書きかけ" : null);

  const autoSave = useEffectEvent(() => {
    if (session) void save(session);
  });
  useEffect(() => {
    if (!hasUnsaved) return;
    const timer = setTimeout(autoSave, AUTO_SAVE_DELAY_MS);
    autoSaveTimer.current = timer;
    return () => clearTimeout(timer);
  }, [session?.key, session?.draft.text, hasUnsaved]);

  useEffect(() => {
    if (session?.progress !== "saved") return;
    const hideLabel = () =>
      setSession((s) => (s?.progress === "saved" ? { ...s, progress: null } : s));
    const timer = setTimeout(hideLabel, SAVED_LABEL_MS);
    return () => clearTimeout(timer);
  }, [session?.key, session?.progress]);

  const changeText = useCallback(
    (text: string) => setSession((s) => s && { ...s, draft: { ...s.draft, text } }),
    [],
  );

  const discardChanges = (discarded: Session) => {
    const restored = { ...discarded, draft: newDraft(discarded.draft.savedText) };
    shownSession.current = restored;
    setSession(restored);
  };

  /** 保存してから閉じる。保存の失敗をまだ表示していない場合は、閉じないで失敗を表示する。 */
  const requestClose = async () => {
    clearTimeout(autoSaveTimer.current);

    if (session && isUnsaved(session.draft)) {
      const isFailureShown = session.draft.error !== null;
      const isSaved = await save(session);
      if (!isSaved && !isFailureShown) return;
      if (shownSession.current?.key !== session.key) return;
      if (!isSaved) discardChanges(session);
    }
    onClose();
  };

  return { session, changeText, requestClose };
}
