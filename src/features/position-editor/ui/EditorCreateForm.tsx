import { useState } from "react";
import {
  gameInfoOf,
  KifuFileFields,
  NewKifuForm,
  NO_PLAYER_NAMES,
  PlayerNameFields,
  useFileTree,
  useNewKifuFile,
  type SaveDirMemory,
} from "@/entities/file-tree";
import type { HandicapPreset } from "@/entities/kifu/model/handicap";
import type { JKFState } from "@/entities/kifu/model/jkf";
import Textarea from "@/shared/ui/Form/Textarea";

const ID_PREFIX = "pos-editor";

type EditorCreateFormProps = {
  state: JKFState;
  /** 開始局面として書き込む手合割。`null` の場合は `state` を書き込む */
  handicap: HandicapPreset | null;
  initialDir?: string;
  /** 最初に選択する保存先を、どの記録から取得するか */
  saveDirMemory: SaveDirMemory;
  onCreated: (absPath: string) => void;
  onCancel: () => void;
  onSubmittingChange: (submitting: boolean) => void;
};

function EditorCreateForm({
  state,
  handicap,
  initialDir,
  saveDirMemory,
  onCreated,
  onCancel,
  onSubmittingChange,
}: EditorCreateFormProps) {
  const { createNewFile } = useFileTree();
  const file = useNewKifuFile({
    memory: saveDirMemory,
    initialDir,
    onCreated,
    onCreatingChange: onSubmittingChange,
  });
  const [players, setPlayers] = useState(NO_PLAYER_NAMES);
  const [note, setNote] = useState("");

  const submit = async () => {
    const content = {
      gameInfo: gameInfoOf(players),
      comment: note,
      initialPosition:
        handicap !== null ? { preset: handicap } : ({ preset: "OTHER", data: state } as const),
    };
    await file.create((dir, named) => createNewFile(dir, { ...named, ...content }));
  };

  return (
    <NewKifuForm file={file} onSubmit={submit} onCancel={onCancel}>
      <KifuFileFields file={file} idPrefix={ID_PREFIX} />
      <PlayerNameFields names={players} onChange={setPlayers} idPrefix={ID_PREFIX} />
      <Textarea
        label="メモ（任意）"
        id={`${ID_PREFIX}-note`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
    </NewKifuForm>
  );
}

export default EditorCreateForm;
