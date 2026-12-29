import { useState } from "react";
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
import type { HandicapPreset } from "@/entities/kifu/model/handicap";
import type { JKFState } from "@/entities/kifu/model/jkf";
import FormField from "@/shared/ui/Form/FormField";
import Textarea from "@/shared/ui/Form/Textarea";

const ID_PREFIX = "pos-editor";

type EditorCreateFormProps = {
  state: JKFState;
  /** 開始局面として書き込む手合割。`null` の場合は `state` を書き込む */
  handicap: HandicapPreset | null;
  initialDir?: string;
  onCreated: (absPath: string) => void;
  onCancel: () => void;
  onSubmittingChange: (submitting: boolean) => void;
};

function EditorCreateForm({
  state,
  handicap,
  initialDir,
  onCreated,
  onCancel,
  onSubmittingChange,
}: EditorCreateFormProps) {
  const { createNewFile } = useFileTree();
  const file = useNewKifuFile({
    memory: "create_file",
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
      <FormField horizontal>
        <KifuNameFields file={file} idPrefix={ID_PREFIX} />
      </FormField>
      <FormField>
        <SaveDirField file={file} idPrefix={ID_PREFIX} />
      </FormField>
      <FormField horizontal>
        <PlayerNameFields names={players} onChange={setPlayers} idPrefix={ID_PREFIX} />
      </FormField>
      <FormField>
        <Textarea
          label="メモ"
          id={`${ID_PREFIX}-note`}
          placeholder="この局面から何を調べるか…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
    </NewKifuForm>
  );
}

export default EditorCreateForm;
