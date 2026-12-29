import { useMemo, useState } from "react";

import {
  gameInfoOf,
  KifuNameFields,
  NewKifuForm,
  NO_PLAYER_NAMES,
  PlayerNameFields,
  SaveDirField,
  useFileTree,
  useNewKifuFile,
} from "@/entities/file-tree";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import FormField from "@/shared/ui/Form/FormField";
import Modal from "@/shared/ui/Modal";
import ModalHead from "@/shared/ui/ModalHead";

import "@/features/create-file/ui/SfenKifuCreateModal.scss";

const TITLE = "課題局面から棋譜を作成";
const ID_PREFIX = "sfen-kifu-create";

type Props = {
  sfen: string;
  closeModal: () => void;
};

export default function SfenKifuCreateDialog({ sfen, closeModal }: Props) {
  const { createNewFile } = useFileTree();
  const file = useNewKifuFile({ memory: "study_position", onCreated: () => closeModal() });
  const [players, setPlayers] = useState(NO_PLAYER_NAMES);

  const position = useMemo(() => stateFromSfen(sfen), [sfen]);
  const previewData = useMemo(() => buildPreviewDataFromSfen(sfen), [sfen]);

  const submit = async () => {
    if (!position) return;
    const content = {
      gameInfo: gameInfoOf(players),
      initialPosition: { preset: "OTHER", data: position },
    } as const;
    await file.create((dir, named) => createNewFile(dir, { ...named, ...content }));
  };

  return (
    <Modal onClose={closeModal} label={TITLE} variant="dialog" size="md" scroll="none">
      <div className="sfen-kifu-create">
        <ModalHead title={TITLE} />

        <div className="sfen-kifu-create__body">
          <div className="sfen-kifu-create__preview">
            <PositionPreviewPane previewData={previewData} />
          </div>

          <NewKifuForm file={file} onSubmit={submit} onCancel={() => closeModal()}>
            <FormField>
              <SaveDirField file={file} idPrefix={ID_PREFIX} onChange={file.clearError} />
            </FormField>
            <FormField horizontal>
              <KifuNameFields file={file} idPrefix={ID_PREFIX} />
            </FormField>
            <FormField horizontal>
              <PlayerNameFields names={players} onChange={setPlayers} idPrefix={ID_PREFIX} />
            </FormField>
          </NewKifuForm>
        </div>
      </div>
    </Modal>
  );
}
