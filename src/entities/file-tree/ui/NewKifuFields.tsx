import type { PlayerNames } from "@/entities/file-tree/lib/playerNames";
import type { NewKifuFile } from "@/entities/file-tree/model/useNewKifuFile";
import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import FolderField from "@/shared/ui/Form/FolderField";
import Select from "@/shared/ui/Form/Select";
import TextInput from "@/shared/ui/Form/TextInput";

type FileProps = {
  file: NewKifuFile;
  /** 入力欄の `id` 属性の先頭に付ける語 */
  idPrefix: string;
};

/** 「ファイル名」と「形式」の入力欄 */
export function KifuNameFields({ file, idPrefix }: FileProps) {
  return (
    <>
      <TextInput
        label="ファイル名"
        id={`${idPrefix}-file-name`}
        placeholder="45角戦法"
        value={file.name}
        onChange={(e) => file.setName(e.target.value)}
        required
      />
      <Select
        label="形式"
        id={`${idPrefix}-format`}
        options={KIFU_FORMAT_OPTIONS}
        value={file.format}
        onChange={file.setFormat}
      />
    </>
  );
}

/** 「保存先」の入力欄 */
export function SaveDirField({
  file,
  idPrefix,
  onChange,
}: FileProps & {
  /** 保存先を変更した時点で呼び出す */
  onChange?: () => void;
}) {
  const { saveDir, isCreating } = file;

  const handleChange = (dir: string) => {
    saveDir.setDir(dir);
    onChange?.();
  };

  return (
    <FolderField
      label="保存先"
      id={`${idPrefix}-dir`}
      value={saveDir.dir ?? ""}
      folders={saveDir.folders}
      recent={saveDir.recent}
      separator={saveDir.separator}
      onChange={handleChange}
      loading={saveDir.loading}
      disabled={isCreating}
      problem={saveDir.problem}
      onPick={saveDir.pick}
    />
  );
}

/** 「先手名」と「後手名」の入力欄 */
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
    <>
      <TextInput
        label="先手名"
        id={`${idPrefix}-black`}
        placeholder="Player1"
        value={names.black}
        onChange={(e) => onChange({ ...names, black: e.target.value })}
      />
      <TextInput
        label="後手名"
        id={`${idPrefix}-white`}
        placeholder="Player2"
        value={names.white}
        onChange={(e) => onChange({ ...names, white: e.target.value })}
      />
    </>
  );
}
