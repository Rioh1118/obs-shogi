import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { describeFsError, type FileConflictState, type FsError } from "@/entities/file-tree";
import { conflictKey, describeConflict } from "@/features/file-conflict/lib/describeConflict";
import { stemLength, workspacePathLabel } from "@/shared/lib/path";
import type { AsyncResult } from "@/shared/lib/result";
import Button from "@/shared/ui/Button/Button";
import { DialogContent } from "@/shared/ui/DialogContent";
import TextInput from "@/shared/ui/Form/TextInput";
import Modal from "@/shared/ui/Modal";
import SoftBreakText from "@/shared/ui/SoftBreakText";
import "@/features/file-conflict/ui/FileConflictDialog.scss";

type OpenProps = {
  conflict: FileConflictState;
  /** ワークスペースのパス。読み込んでいない場合は `null` */
  rootPath: string | null;
  onCancel: () => void;
  /** 入力した名前で操作を再実行する。失敗はダイアログの中に表示する */
  onSubmitRename: (nextName: string) => AsyncResult<void, FsError>;
};

function problemOf({ code }: FsError): string {
  return code === "already_exists" ? "この名前も使用されています。" : describeFsError(code);
}

function OpenConflictDialog({ conflict, rootPath, onCancel, onSubmitRename }: OpenProps) {
  const [description] = useState(() => describeConflict(conflict.request));
  const { title, requestedName, placeLabel, place } = description;
  const takenName = describeConflict(conflict.request).requestedName;

  const inputRef = useRef<HTMLInputElement>(null);
  const [draftName, setDraftName] = useState(requestedName);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const selectStem = useEffectEvent(() => {
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(0, stemLength(requestedName));
  });
  useEffect(() => {
    requestAnimationFrame(selectStem);
  }, []);

  const nextName = draftName.trim();
  const isNameSendable = nextName !== "" && nextName !== requestedName && nextName !== takenName;

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    setDraftName(e.target.value);
    setProblem(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isNameSendable || isSubmitting) return;

    setIsSubmitting(true);
    setProblem(null);
    try {
      const renamed = await onSubmitRename(nextName);
      if (!renamed.success) setProblem(problemOf(renamed.error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const actions = (
    <>
      <Button onClick={onCancel} disabled={isSubmitting}>
        キャンセル
      </Button>
      <Button type="submit" tone="primary" isLoading={isSubmitting} disabled={!isNameSendable}>
        {description.submitLabel}
      </Button>
    </>
  );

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
        <DialogContent title={title} description={description.outcome} actions={actions}>
          <TextInput
            id="file-conflict-name"
            ref={inputRef}
            label="新しい名前"
            value={draftName}
            onChange={handleChange}
            problem={problem}
            autoComplete="off"
            spellCheck={false}
            readOnly={isSubmitting}
          />
          <p className="file-conflict__place">
            {placeLabel}: <SoftBreakText text={workspacePathLabel(place, rootPath)} />
          </p>
        </DialogContent>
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
