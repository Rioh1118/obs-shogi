import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  FsErrorView,
  isResolvedByConflictDialog,
  useFileTree,
  useSaveDir,
  type FsError,
} from "@/entities/file-tree";
import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import Form from "@/shared/ui/Form/Form";
import FormField from "@/shared/ui/Form/FormField";
import Textarea from "@/shared/ui/Form/Textarea";
import TextInput from "@/shared/ui/Form/TextInput";
import Select from "@/shared/ui/Form/Select";
import FolderField from "@/shared/ui/Form/FolderField";
import Button from "@/shared/ui/Button/Button";
import InlineNotice from "@/shared/ui/notification/InlineNotice";
import { useKifuImportDraft } from "@/features/create-file/model/useKifuImportDraft";
import ImportedKifuSummary from "@/features/create-file/ui/ImportedKifuSummary";
import "@/features/create-file/ui/KifuImportForm.scss";

const HOW_TO_FIX = "KIF / KI2 / CSA / JKF のいずれかを、先頭から末尾まで貼り付けてください。";

function KifuImportForm({
  onCreated,
  onCancel,
  hidden = false,
  focusOnShow = true,
  dirPath,
  onSubmittingChange,
  onDirtyChange,
}: {
  onCreated: (absPath: string) => void;
  onCancel: () => void;
  hidden?: boolean;
  focusOnShow?: boolean;
  dirPath: string;
  onSubmittingChange?: (submitting: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { importKifuFile } = useFileTree();

  const {
    rawContent,
    setRawContent,
    fileName,
    setFileName,
    format,
    setFormat,
    read,
    fullFileName,
    isDirty,
  } = useKifuImportDraft();

  const [submitError, setSubmitError] = useState<FsError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  const saveDir = useSaveDir("create_file", dirPath);
  const { targetDir, remember } = saveDir;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    const name = fullFileName;
    const text = rawContent.trim();

    if (!name || !text || !targetDir) return;
    if (!read?.readable) return;
    if (isSubmitting) return;

    setSubmitError(null);
    setIsSubmitting(true);
    onSubmittingChange?.(true);
    try {
      const result = await importKifuFile(targetDir, name, text);
      if (result.success) {
        void remember();
        onCreated(result.data);
        return;
      }

      if (!isResolvedByConflictDialog(result.error.code)) {
        setSubmitError(result.error);
      }
    } finally {
      setIsSubmitting(false);
      onSubmittingChange?.(false);
    }
  };

  useEffect(() => {
    if (hidden || !focusOnShow) return;
    requestAnimationFrame(() => rawRef.current?.focus());
  }, [hidden, focusOnShow]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (read && !read.readable && read.cause) {
      console.error("[create-file] 貼られた棋譜を読めなかった", read.cause);
    }
  }, [read]);

  return (
    <div className="kifu-import" hidden={hidden}>
      <Form
        onSubmit={handleSubmit}
        foot={
          <>
            <Button onClick={onCancel} disabled={isSubmitting}>
              キャンセル
            </Button>
            <Button
              type="submit"
              tone="primary"
              isLoading={isSubmitting}
              disabled={!fullFileName || !read?.readable || !targetDir}
            >
              {isSubmitting ? "作成中…" : "作成"}
            </Button>
          </>
        }
      >
        <FormField>
          <Textarea
            label="棋譜テキスト"
            id="kifu-import-raw"
            ref={rawRef}
            placeholder=".kif / .ki2 / .csa / .jkf を貼り付け"
            value={rawContent}
            onChange={(e) => setRawContent(e.target.value)}
          />
        </FormField>

        {read?.readable && (
          <ImportedKifuSummary format={read.format} moves={read.moves} jkf={read.jkf} />
        )}
        {read && !read.readable && (
          <InlineNotice
            tier="danger"
            title="棋譜として読めませんでした"
            body={`${read.message}${HOW_TO_FIX}`}
          />
        )}

        <FormField horizontal>
          <TextInput
            label="ファイル名"
            id="kifu-import-file-name"
            placeholder="45角戦法"
            value={fileName}
            onChange={(e) => setFileName(e.target.value)}
            required
          />
          <Select
            label="形式"
            id="kifu-import-format"
            options={KIFU_FORMAT_OPTIONS}
            value={format}
            onChange={setFormat}
          />
          <FolderField
            label="保存先"
            id="kifu-import-dir"
            value={saveDir.dir ?? ""}
            folders={saveDir.folders}
            recent={saveDir.recent}
            separator={saveDir.separator}
            onChange={saveDir.setDir}
            loading={saveDir.loading}
            disabled={isSubmitting}
            problem={saveDir.problem}
            onPick={saveDir.pick}
          />
        </FormField>

        {submitError && (
          <FormField>
            <FsErrorView error={submitError} />
          </FormField>
        )}
      </Form>
    </div>
  );
}

export default KifuImportForm;
