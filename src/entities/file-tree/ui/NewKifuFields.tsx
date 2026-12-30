import type { PlayerNames } from "@/entities/file-tree/lib/playerNames";
import type { NewKifuFile } from "@/entities/file-tree/model/useNewKifuFile";
import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import FolderField from "@/shared/ui/Form/FolderField";
import FormField from "@/shared/ui/Form/FormField";
import Segment from "@/shared/ui/Form/Segment";
import TextInput from "@/shared/ui/Form/TextInput";

type FileProps = {
  file: NewKifuFile;
  /** 入力欄の `id` 属性の先頭に付ける語 */
  idPrefix: string;
};

/** 「ファイル名」「形式」「保存先」の入力欄 */
export function KifuFileFields({ file, idPrefix }: FileProps) {
  const { saveDir } = file;

  return (
    <>
      <TextInput
        label="ファイル名"
        id={`${idPrefix}-file-name`}
        placeholder="例: 45角戦法"
        value={file.name}
        onChange={(e) => file.setName(e.target.value)}
        problem={file.nameProblem}
        required
      />
      <Segment
        label="形式"
        options={KIFU_FORMAT_OPTIONS}
        value={file.format}
        onChange={file.setFormat}
      />
      <FolderField
        label="保存先"
        id={`${idPrefix}-dir`}
        value={saveDir.dir ?? ""}
        folders={saveDir.folders}
        recent={saveDir.recent}
        separator={saveDir.separator}
        onChange={saveDir.setDir}
        loading={saveDir.loading}
        disabled={file.isCreating}
        problem={saveDir.problem}
        onPick={saveDir.pick}
      />
    </>
  );
}

/** 先手と後手の名前の入力欄 */
export function PlayerNameFields({
  names,
  onChange,
  idPrefix,
}: {
  names: PlayerNames;
  onChange: (names: PlayerNames) => void;
  idPrefix: string;
}) {
  return (
    <FormField horizontal>
      <TextInput
        label="先手（任意）"
        id={`${idPrefix}-black`}
        value={names.black}
        onChange={(e) => onChange({ ...names, black: e.target.value })}
      />
      <TextInput
        label="後手（任意）"
        id={`${idPrefix}-white`}
        value={names.white}
        onChange={(e) => onChange({ ...names, white: e.target.value })}
      />
    </FormField>
  );
}
