import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { describeFsError, type FileConflictState, type FsError } from "@/entities/file-tree";
import { conflictKey, describeConflict } from "@/features/file-conflict/lib/describeConflict";
import ConflictMeta from "@/features/file-conflict/ui/ConflictMeta";
import { stemLength } from "@/shared/lib/path";
import type { AsyncResult } from "@/shared/lib/result";
import Button from "@/shared/ui/Button/Button";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import "@/features/file-conflict/ui/FileConflictDialog.scss";

type OpenProps = {
  conflict: FileConflictState;
  onCancel: () => void;
  /** 入力した名前で操作を再実行する。失敗はダイアログの中に表示する */
  onSubmitRename: (nextName: string) => AsyncResult<void, FsError>;
};

function OpenConflictDialog({ conflict, onCancel, onSubmitRename }: OpenProps) {
  const description = describeConflict(conflict.request);
  const { title, requestedName } = description;

  const inputRef = useRef<HTMLInputElement>(null);
  const [draftName, setDraftName] = useState(requestedName);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<FsError | null>(null);

  const selectStem = useEffectEvent(() => {
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(0, stemLength(requestedName));
  });
  useEffect(() => {
    requestAnimationFrame(selectStem);
  }, []);

  const nextName = draftName.trim();
  const isNameSendable = nextName !== "" && nextName !== requestedName;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isNameSendable || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const renamed = await onSubmitRename(nextName);
      if (!renamed.success) setSubmitError(renamed.error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      onClose={onCancel}
      label={title}
      variant="dialog"
      size="sm"
      scroll="none"
      closeOnEsc={!isSubmitting}
      closeOnOverlay={!isSubmitting}
    >
      <form className="file-conflict" onSubmit={handleSubmit}>
        <ModalHead title={title} description={description.reason} />

        <div className="file-conflict__body">
          <ConflictMeta description={description} error={conflict.error} />

          <section className="file-conflict__editor">
            <label className="file-conflict__editorLabel" htmlFor="file-conflict-name">
              新しい名前
            </label>

            <input
              id="file-conflict-name"
              ref={inputRef}
              className="file-conflict__input"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              readOnly={isSubmitting}
            />

            {submitError ? (
              <p className="file-conflict__error" role="alert">
                {describeFsError(submitError.code)}
              </p>
            ) : (
              <p className="file-conflict__hint">同じ場所で重複しない名前を入力してください。</p>
            )}
          </section>
        </div>

        <ModalFoot>
          <Button onClick={onCancel} disabled={isSubmitting}>
            キャンセル
          </Button>

          <Button type="submit" tone="primary" isLoading={isSubmitting} disabled={!isNameSendable}>
            {description.submitLabel}
          </Button>
        </ModalFoot>
      </form>
    </Modal>
  );
}

type Props = Omit<OpenProps, "conflict"> & { conflict: FileConflictState | null };

/** 名前の重複を表示して、別の名前を入力するダイアログ。同じ操作で再び重複した場合は、入力した名前を残す。 */
export default function FileConflictDialog({ conflict, ...handlers }: Props) {
  if (!conflict) return null;
  return <OpenConflictDialog key={conflictKey(conflict)} conflict={conflict} {...handlers} />;
}
