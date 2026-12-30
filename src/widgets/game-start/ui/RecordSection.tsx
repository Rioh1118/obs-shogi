import { readRecentSaveDirs, useAppConfig } from "@/entities/app-config";
import { separatorOf, useFileTree, usePickFolder } from "@/entities/file-tree";
import { recordFileNamePreview } from "@/features/game-record";
import FolderField from "@/shared/ui/Form/FolderField";
import Segment from "@/shared/ui/Form/Segment";
import { RECORD_FORMATS, type GameStartForm } from "@/widgets/game-start/lib/form";
import type { Players } from "@/widgets/game-start/lib/player";
import { folderOptions } from "@/widgets/game-start/lib/recordFolder";

const FORMAT_OPTIONS = RECORD_FORMATS.map((format) => ({ value: format, label: format }));

function previewPlayer({ choice, humanName }: Players["black"]) {
  return choice.kind === "human"
    ? { kind: "human" as const, name: humanName }
    : { kind: "engine" as const, name: choice.label, enginePath: "" };
}

type Props = Pick<GameStartForm, "folder" | "format" | "players"> & {
  problem: string | null;
  busy: boolean;
  onChange: (patch: Partial<Pick<GameStartForm, "folder" | "format">>) => void;
};

export default function RecordSection({ folder, format, players, problem, busy, onChange }: Props) {
  const { config } = useAppConfig();
  const { fileTree } = useFileTree();
  const pickFolder = usePickFolder("記録先");
  const preview = recordFileNamePreview(
    previewPlayer(players.black),
    previewPlayer(players.white),
    format,
  );

  return (
    <div className="game-start__section">
      <FolderField
        label="記録先"
        id="game-start-folder"
        value={folder}
        folders={folderOptions(fileTree)}
        recent={readRecentSaveDirs(config?.save_dir_recent)}
        separator={separatorOf(fileTree?.path ?? "")}
        onChange={(next) => onChange({ folder: next })}
        disabled={busy || fileTree === null}
        problem={problem}
        onPick={pickFolder}
      />
      <Segment
        label="形式"
        hidesLabel
        options={FORMAT_OPTIONS}
        value={format}
        onChange={(next) => onChange({ format: next })}
      />
      <p className="game-start__note">{preview} を作成します</p>
    </div>
  );
}
