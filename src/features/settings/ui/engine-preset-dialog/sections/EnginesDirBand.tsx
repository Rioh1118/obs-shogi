import {
  canCreateEnginesDir,
  canRevealEnginesDir,
  classifyEnginesDir,
  type EnginesDir,
} from "@/entities/engine-files/lib/enginesDir";
import type { EngineFilesIndexState } from "@/features/settings/model/useEngineFilesIndex";
import Button from "@/shared/ui/Button/Button";
import RescanButton from "@/features/settings/ui/engine-preset-dialog/sections/RescanButton";

const ENGINES_DIR_HINT: Record<EnginesDir, ((path: string) => string) | null> = {
  unknown: null,
  dir: null,
  missing: (path) => `engines/ フォルダがありません（${path}）。`,
  other: (path) =>
    `engines がフォルダではありません（${path}）。同じ名前のものを削除してください。`,
};

export default function EnginesDirBand({ library }: { library: EngineFilesIndexState }) {
  const { index, scan, rescan, createEnginesDir, openEnginesDir } = library;
  const dir = classifyEnginesDir(index?.engines_dir);
  const hint = ENGINES_DIR_HINT[dir];
  if (!hint) return null;

  const loading = scan.status === "loading";
  const path = index?.engines_dir.path ?? "";

  return (
    <div className="presetDialog__hintWarn">
      {hint(path)}
      <div className="presetDialog__bandActions">
        {canCreateEnginesDir(dir) && (
          <Button tone="accent" size="sm" onClick={createEnginesDir} disabled={loading}>
            フォルダを作成
          </Button>
        )}
        {canRevealEnginesDir(dir) && (
          <Button size="sm" onClick={() => void openEnginesDir(path)}>
            engines を表示
          </Button>
        )}
        <RescanButton loading={loading} onClick={rescan} />
      </div>
    </div>
  );
}
