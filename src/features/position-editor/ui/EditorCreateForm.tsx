import { useCallback, useMemo, useState, type FormEvent } from "react";
import type { HandicapPreset } from "@/entities/kifu/model/handicap";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { KIFU_FORMAT_OPTIONS, kifuFileName, type KifuFormat } from "@/entities/kifu/model/kifu";
import {
  FsErrorView,
  isResolvedByConflictDialog,
  useFileTree,
  useSaveDir,
  type FsError,
} from "@/entities/file-tree";
import Form from "@/shared/ui/Form/Form";
import FormField from "@/shared/ui/Form/FormField";
import TextInput from "@/shared/ui/Form/TextInput";
import Select from "@/shared/ui/Form/Select";
import FolderField from "@/shared/ui/Form/FolderField";
import Textarea from "@/shared/ui/Form/Textarea";
import Button from "@/shared/ui/Button/Button";

type EditorCreateFormProps = {
  state: JKFState;
  handicap: HandicapPreset | null;
  initialDir?: string;
  onCreated: (absPath: string) => void;
  onCancel: () => void;
  isSubmitting: boolean;
  onSubmittingChange: (submitting: boolean) => void;
};

function EditorCreateForm({
  state,
  handicap,
  initialDir,
  onCreated,
  onCancel,
  isSubmitting,
  onSubmittingChange,
}: EditorCreateFormProps) {
  const { createNewFile } = useFileTree();

  const [fileName, setFileName] = useState("");
  const [format, setFormat] = useState<KifuFormat>("kif");
  const [blackPlayer, setBlackPlayer] = useState("");
  const [whitePlayer, setWhitePlayer] = useState("");
  const [note, setNote] = useState("");
  const [submitError, setSubmitError] = useState<FsError | null>(null);

  const saveDir = useSaveDir("create_file", initialDir);
  const { targetDir, remember } = saveDir;

  const fullFileName = useMemo(() => kifuFileName(fileName, format), [fileName, format]);

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!fullFileName || !targetDir || isSubmitting) return;

      setSubmitError(null);
      onSubmittingChange(true);
      const result = await createNewFile(targetDir, {
        fileName: fullFileName,
        format,
        gameInfo: {
          black: blackPlayer.trim() || undefined,
          white: whitePlayer.trim() || undefined,
        },
        comment: note,
        initialPosition:
          handicap !== null ? { preset: handicap } : { preset: "OTHER", data: state },
      });
      onSubmittingChange(false);

      if (result.success) {
        void remember();
        onCreated(result.data);
        return;
      }

      if (!isResolvedByConflictDialog(result.error.code)) {
        setSubmitError(result.error);
      }
    },
    [
      state,
      handicap,
      fullFileName,
      format,
      blackPlayer,
      whitePlayer,
      note,
      targetDir,
      remember,
      isSubmitting,
      createNewFile,
      onCreated,
      onSubmittingChange,
    ],
  );

  return (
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
            disabled={!fullFileName || !targetDir}
          >
            {isSubmitting ? "作成中…" : "作成"}
          </Button>
        </>
      }
    >
      <FormField horizontal>
        <TextInput
          label="ファイル名"
          id="pos-editor-file-name"
          placeholder="45角戦法"
          value={fileName}
          onChange={(e) => setFileName(e.target.value)}
          required
        />
        <Select
          label="形式"
          id="pos-editor-format"
          options={KIFU_FORMAT_OPTIONS}
          value={format}
          onChange={setFormat}
        />
      </FormField>

      <FormField>
        <FolderField
          label="保存先"
          id="pos-editor-dir"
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

      <FormField horizontal>
        <TextInput
          label="先手名"
          id="pos-editor-black"
          placeholder="Player1"
          value={blackPlayer}
          onChange={(e) => setBlackPlayer(e.target.value)}
        />
        <TextInput
          label="後手名"
          id="pos-editor-white"
          placeholder="Player2"
          value={whitePlayer}
          onChange={(e) => setWhitePlayer(e.target.value)}
        />
      </FormField>

      <FormField>
        <Textarea
          label="メモ"
          id="pos-editor-note"
          placeholder="この局面から何を調べるか…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>

      {submitError && (
        <FormField>
          <FsErrorView error={submitError} />
        </FormField>
      )}
    </Form>
  );
}

export default EditorCreateForm;
