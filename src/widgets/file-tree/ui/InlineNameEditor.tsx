import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { describeFsError, type CommitOutcome, type FsError } from "@/entities/file-tree";
import { stemLength } from "@/shared/lib/path";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

import "@/widgets/file-tree/ui/InlineNameEditor.scss";

/**
 * 改名と作成の名前の欄。描かれている間が編集中で、「閉じている」という状態は持たない。
 * 呼び出し側は5経路とも `isRenaming` か `showCreateRow` で分岐して unmount する
 * （`inline-name-editor.md` の E0）
 */
type InlineNameEditorProps = {
  initialName: string;
  /**
   * 確定の結果。**成功と「失敗したがここには出さない」を型で分ける**（`CommitOutcome`）。
   * どちらも `undefined` にすると、送り直しを止める判断がこちらから消える。
   *
   * `shown` に載るのは名前を直せば通る失敗だけ。それ以外は provider が
   * 通知（`state.error`）か衝突の対話（`state.conflict`）へ振り分け、
   * reducer はどちらでも編集行を閉じる。
   * 絞り込みは `entities/file-tree/lib/commitName` が持つ。
   */
  onCommit: (nextName: string) => Promise<CommitOutcome>;
  onCancel: () => void;
  /**
   * 欄が unmount されたあとに失敗が返ったときの行き先。
   *
   * 確定の最中に呼び出し側が編集行を閉じると（reducer の `case "error"` など）、
   * 返ってきた失敗を出す場所が無い。名前の失敗は provider が通知へ積まない
   * （出す責任がここだけにある）ので、ここで捨てると**どの出口にも出ない**。
   *
   * 欄が残っているなら閉じずにその場へ出すので、ここへは来ない。
   * 判定は `inputRef.current` の有無で、「欄の外へ出たか」は見ない
   */
  onUnshowable: (error: FsError) => void;
  className?: string;

  // "file" なら拡張子手前まで選択、"all" なら全文選択
  selectMode?: "file" | "all";
};

function InlineNameEditor({
  initialName,
  onCommit,
  onCancel,
  onUnshowable,
  className = "file-name__input",
  selectMode = "all",
}: InlineNameEditorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef(false);
  // 送信中と、直前に落ちた名前。blur でも確定するので、この2つが無いと
  // 外をクリックするたびに同じ名前が送り直され、同じ失敗が出続けて閉じられない
  const inFlightRef = useRef(false);
  const rejectedRef = useRef<string | null>(null);
  const [draft, setDraft] = useState(initialName);
  const [error, setError] = useState<FsError | null>(null);

  useEffect(() => {
    setDraft(initialName);
    setError(null);
    rejectedRef.current = null;

    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();

      if (selectMode === "file") {
        el.setSelectionRange(0, stemLength(initialName));
      } else {
        el.select();
      }
    });
  }, [initialName, selectMode]);

  /**
   * 打った名前を確定する。Enter と blur の両方から来る。
   *
   * **失敗しても閉じない。** 閉じると打った文字列ごと消え、「直すための入力欄が、
   * 直せという知らせに巻き込まれて消える」形になる（`isNameInputError` の TSDoc）。
   *
   * 焦点も動かさない。blur を起こしたのが「別の行をクリックした」なら、
   * 確定は click より前のマイクロタスクで返るので、`focus()` は利用者が移った先から
   * 焦点を奪い返す。押した行は開くのにキーボードはここに残り、この欄の Escape は改名の
   * 取り消しとして使われる（`preventDefault()` するので、ほかの部品は受けない）。
   *
   * 閉じるのは2つ。送るものが無いとき（空欄・`initialName` と同じ）と、
   * 欄そのものが無くなったとき（呼び出し側が閉じた）。失敗では閉じない。
   */
  const commit = async () => {
    const next = draft.trim();

    // Escape で立てたフラグを戻す。ここへ来たということは取り消しではない
    cancelRef.current = false;

    // 空欄と同名は送っても何も変わらない。編集を閉じるだけにする
    if (!next || next === initialName) {
      onCancel();
      return;
    }

    // 一度落ちた名前を blur のたびに送り直すと、同じ失敗が出続けて閉じられない
    if (inFlightRef.current || next === rejectedRef.current) return;

    inFlightRef.current = true;
    try {
      const outcome = await onCommit(next);

      // 欄がもう無い（呼び出し側が閉じた）。名前の失敗は provider が通知へ積まない
      // ので、ここで捨てるとどの出口にも出ない
      if (!outcome.ok && outcome.shown && !inputRef.current) {
        onUnshowable(outcome.shown);
        onCancel();
        return;
      }

      // 通らなかったなら、ここに出さない失敗でも送り直さない
      rejectedRef.current = outcome.ok ? null : next;
      setError(outcome.ok ? null : (outcome.shown ?? null));
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    setDraft(e.target.value);
    setError(null);
    rejectedRef.current = null;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 変換を確定する Enter と、変換を取り消す Escape は日本語入力のもの
    if (isImeComposing(e.nativeEvent) || !isUnmodified(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      cancelRef.current = true;
      onCancel();
    }
  };

  const handleBlur = () => {
    if (cancelRef.current) {
      cancelRef.current = false;
      return;
    }

    // 送信中なら確定し直さない。`inFlightRef` が握り潰すだけ
    if (inFlightRef.current) return;

    // 落ちた名前のまま外へ出たら編集を閉じる。残すと、失敗の箱が
    // 行の上に出たまま閉じる手段が無くなる（Escape は入力欄にしか届かない）
    if (draft.trim() === rejectedRef.current) {
      onCancel();
      return;
    }

    void commit();
  };

  return (
    <span className="inline-name-editor">
      <input
        ref={inputRef}
        className={className}
        value={draft}
        aria-invalid={error ? true : undefined}
        onChange={handleChange}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />
      {/* 行を押し広げて全文を出す。理由は docs/state-transitions/inline-name-editor.md */}
      {/* 領域は常設する。中身と同時に DOM へ入れると、VoiceOver は
          live region の変化として読まない。焦点を戻さない形にした以上、
          キーボードだけの利用者へはここからしか伝わらない */}
      <span className="inline-name-editor__error" role="alert">
        {error ? describeFsError(error.code) : ""}
      </span>
    </span>
  );
}

export default InlineNameEditor;
