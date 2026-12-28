import { useEffect, useRef, useState, type FormEvent } from "react";
import Modal from "@/shared/ui/Modal";
import ModalFoot from "@/shared/ui/ModalFoot";
import ModalHead from "@/shared/ui/ModalHead";
import Button from "@/shared/ui/Button/Button";

import type { FileConflictDialogProps } from "@/features/file-conflict/model/types";
import { describeFsError, type FsError } from "@/entities/file-tree";
import { stemLength } from "@/shared/lib/path";
import { getConflictCopy } from "@/features/file-conflict/lib/getConflictCopy";
import { getConflictSessionKey } from "@/features/file-conflict/lib/getConflictSessionKey";
import { getRequestedName } from "@/features/file-conflict/lib/getRequestedName";
import ConflictMeta from "@/features/file-conflict/ui/ConflictMeta";

import "@/features/file-conflict/ui/FileConflictDialog.scss";

function FileConflictDialog({ conflict, onCancel, onSubmitRename }: FileConflictDialogProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draftName, setDraftName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<FsError | null>(null);

  const sessionKey = conflict ? getConflictSessionKey(conflict) : null;
  const requestedNameRef = useRef("");
  requestedNameRef.current = conflict ? getRequestedName(conflict) : "";

  useEffect(() => {
    if (!sessionKey) return;

    const requestedName = requestedNameRef.current;
    setDraftName(requestedName);
    setSubmitError(null);

    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(0, stemLength(requestedName));
    });
  }, [sessionKey]);

  if (!conflict) return null;

  const copy = getConflictCopy(conflict);
  const requestedName = getRequestedName(conflict);
  const trimmed = draftName.trim();

  const isNameSendable = trimmed.length > 0 && trimmed !== requestedName;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isNameSendable || isSubmitting) return;

    try {
      setIsSubmitting(true);
      setSubmitError(null);
      const res = await onSubmitRename(trimmed);
      if (!res.success) setSubmitError(res.error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      onClose={onCancel}
      label={copy.title}
      variant="dialog"
      size="sm"
      scroll="none"
      closeOnEsc={!isSubmitting}
      closeOnOverlay={!isSubmitting}
    >
      <form className="file-conflict" onSubmit={handleSubmit}>
        <ModalHead title={copy.title} description={copy.description} />

        <div className="file-conflict__body">
          <ConflictMeta conflict={conflict} />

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
            {copy.cancelLabel}
          </Button>

          <Button type="submit" tone="primary" isLoading={isSubmitting} disabled={!isNameSendable}>
            {copy.renameLabel}
          </Button>
        </ModalFoot>
      </form>
    </Modal>
  );
}

export default FileConflictDialog;
