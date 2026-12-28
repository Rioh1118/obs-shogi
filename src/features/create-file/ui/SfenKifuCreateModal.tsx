import { useCallback, useMemo, useState, type FormEvent } from "react";

import Modal from "@/shared/ui/Modal";
import ModalHead from "@/shared/ui/ModalHead";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import {
  FsErrorView,
  isResolvedByConflictDialog,
  useFileTree,
  useSaveDir,
  type FsError,
} from "@/entities/file-tree";
import { KIFU_FORMAT_OPTIONS, kifuFileName, type KifuFormat } from "@/entities/kifu/model/kifu";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";

import Form from "@/shared/ui/Form/Form";
import FormField from "@/shared/ui/Form/FormField";
import TextInput from "@/shared/ui/Form/TextInput";
import Select from "@/shared/ui/Form/Select";
import FolderField from "@/shared/ui/Form/FolderField";
import Button from "@/shared/ui/Button/Button";

import "@/features/create-file/ui/SfenKifuCreateModal.scss";

function SfenKifuCreateDialog({ sfen, closeModal }: { sfen: string; closeModal: () => void }) {
  const { createNewFile } = useFileTree();

  const [fileName, setFileName] = useState("");
  const [format, setFormat] = useState<KifuFormat>("kif");
  const [blackPlayer, setBlackPlayer] = useState("");
  const [whitePlayer, setWhitePlayer] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<FsError | null>(null);
  const saveDir = useSaveDir("study_position");
  const { targetDir, setDir, remember } = saveDir;

  const sfenInitial = useMemo(() => {
    const data = stateFromSfen(sfen);
    return data ? ({ preset: "OTHER", data } as const) : null;
  }, [sfen]);

  const previewData = useMemo(() => buildPreviewDataFromSfen(sfen), [sfen]);

  const fullFileName = useMemo(() => kifuFileName(fileName, format), [fileName, format]);

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!fullFileName || !sfenInitial || isSubmitting) return;

      if (targetDir === null) return;

      setSubmitError(null);
      setIsSubmitting(true);
      const result = await createNewFile(targetDir, {
        fileName: fullFileName,
        format,
        gameInfo: {
          black: blackPlayer.trim() || undefined,
          white: whitePlayer.trim() || undefined,
        },
        initialPosition: sfenInitial,
      });
      setIsSubmitting(false);

      if (result.success) {
        void remember();
        closeModal();
        return;
      }

      if (!isResolvedByConflictDialog(result.error.code)) {
        setSubmitError(result.error);
      }
    },
    [
      format,
      blackPlayer,
      whitePlayer,
      targetDir,
      remember,
      fullFileName,
      sfenInitial,
      isSubmitting,
      createNewFile,
      closeModal,
    ],
  );

  const handleDirChange = (dir: string) => {
    setDir(dir);
    setSubmitError(null);
  };

  return (
    <Modal
      onClose={closeModal}
      label="課題局面から棋譜を作成"
      variant="dialog"
      size="md"
      scroll="none"
    >
      <div className="sfen-kifu-create">
        <ModalHead title="課題局面から棋譜を作成" />

        <div className="sfen-kifu-create__body">
          <div className="sfen-kifu-create__preview">
            <PositionPreviewPane previewData={previewData} />
          </div>

          <Form
            onSubmit={handleSubmit}
            foot={
              <>
                <Button onClick={() => closeModal()} disabled={isSubmitting}>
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
            <FormField>
              <FolderField
                label="保存先"
                id="sfen-kifu-create-dir"
                value={saveDir.dir ?? ""}
                folders={saveDir.folders}
                recent={saveDir.recent}
                separator={saveDir.separator}
                onChange={handleDirChange}
                loading={saveDir.loading}
                disabled={isSubmitting}
                problem={saveDir.problem}
                onPick={saveDir.pick}
              />
            </FormField>

            <FormField horizontal>
              <TextInput
                label="ファイル名"
                id="sfen-kifu-create-file-name"
                placeholder="45角戦法"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                required
              />
              <Select
                label="形式"
                id="sfen-kifu-create-format"
                options={KIFU_FORMAT_OPTIONS}
                value={format}
                onChange={setFormat}
              />
            </FormField>

            <FormField horizontal>
              <TextInput
                label="先手名"
                id="sfen-kifu-create-black"
                placeholder="Player1"
                value={blackPlayer}
                onChange={(e) => setBlackPlayer(e.target.value)}
              />
              <TextInput
                label="後手名"
                id="sfen-kifu-create-white"
                placeholder="Player2"
                value={whitePlayer}
                onChange={(e) => setWhitePlayer(e.target.value)}
              />
            </FormField>

            {submitError && (
              <FormField>
                <FsErrorView error={submitError} />
              </FormField>
            )}
          </Form>
        </div>
      </div>
    </Modal>
  );
}

export default function SfenKifuCreateModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "sfen-kifu-create";
  return isOpen && params.sfen ? (
    <SfenKifuCreateDialog sfen={params.sfen} closeModal={closeModal} />
  ) : null;
}
