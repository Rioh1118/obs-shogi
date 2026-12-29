import { readRecentSaveDirs, useAppConfig } from "@/entities/app-config";
import { separatorOf, useFileTree, usePickFolder } from "@/entities/file-tree";
import { recordFileNamePreview } from "@/features/game-record";
import FolderField from "@/shared/ui/Form/FolderField";
import Select from "@/shared/ui/Form/Select";
import { RECORD_FORMATS, type GameStartForm } from "@/widgets/game-start/lib/form";
import type { Players } from "@/widgets/game-start/lib/player";
import { folderOptions } from "@/widgets/game-start/lib/recordFolder";
import StartSection from "@/widgets/game-start/ui/StartSection";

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
  const pickFolder = usePickFolder("フォルダ");
  const preview = recordFileNamePreview(
    previewPlayer(players.black),
    previewPlayer(players.white),
    format,
  );

  return (
    <StartSection headingId="game-start-record" heading="記録先">
      <div className="game-start__record-row">
        <div className="game-start__folder">
          <FolderField
            label="フォルダ"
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
        </div>
        <Select
          label="形式"
          id="game-start-format"
          options={FORMAT_OPTIONS}
          value={format}
          onChange={(next) => onChange({ format: next })}
        />
      </div>
      <p className="game-start__note">
        <code className="game-start__file-name">{preview}</code> を作成します。年月日_時刻
        には「対局を始める」を押したときの日時が入ります。
      </p>
    </StartSection>
  );
}
