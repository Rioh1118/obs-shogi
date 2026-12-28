import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { describeFsError, type CommitOutcome, type FsError } from "@/entities/file-tree";
import { stemLength } from "@/shared/lib/path";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";

import "@/widgets/file-tree/ui/InlineNameEditor.scss";

type InlineNameEditorProps = {
  initialName: string;
  onCommit: (nextName: string) => Promise<CommitOutcome>;
  onCancel: () => void;
  onUnshowable: (error: FsError) => void;
  className?: string;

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

  const commit = async () => {
    const next = draft.trim();

    cancelRef.current = false;

    if (!next || next === initialName) {
      onCancel();
      return;
    }

    if (inFlightRef.current || next === rejectedRef.current) return;

    inFlightRef.current = true;
    try {
      const outcome = await onCommit(next);

      if (!outcome.ok && outcome.shown && !inputRef.current) {
        onUnshowable(outcome.shown);
        onCancel();
        return;
      }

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

    if (inFlightRef.current) return;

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
      {/* VoiceOver は、内容と同時に DOM に追加した live region を読み上げない */}
      <span className="inline-name-editor__error" role="alert">
        {error ? describeFsError(error.code) : ""}
      </span>
    </span>
  );
}

export default InlineNameEditor;
