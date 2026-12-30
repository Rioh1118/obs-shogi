import {
  canCreateEnginesDir,
  canRevealEnginesDir,
  type EnginesDir,
} from "@/entities/engine-files/lib/enginesDir";
import type { EngineFilesActions } from "@/features/settings/model/useEngineFiles";
import { useCopyText } from "@/shared/lib/useCopyText";
import Button from "@/shared/ui/Button/Button";

type Props = {
  path: string;
  hasRoot: boolean;
  enginesDir: EnginesDir;
  isScanning: boolean;
  /** 「もう一度読み込む」を表示するかどうか。同じ操作を案内に表示している場合は偽にする */
  showsRescan: boolean;
  actions: EngineFilesActions;
};

export function FolderActions({
  path,
  hasRoot,
  enginesDir,
  isScanning,
  showsRescan,
  actions,
}: Props) {
  const copy = useCopyText();

  return (
    <div className="engineFolder__actions">
      <Button size="sm" onClick={actions.selectRoot}>
        選択…
      </Button>
      <Button
        size="sm"
        onClick={actions.openEngineRoot}
        disabled={!hasRoot}
        title="Finder/Explorer で開く"
      >
        開く
      </Button>
      <Button
        size="sm"
        onClick={() => void copy(path, "パスをコピーできませんでした")}
        disabled={!hasRoot}
      >
        コピー
      </Button>
      <Button
        size="sm"
        onClick={actions.openEnginesDir}
        disabled={!canRevealEnginesDir(enginesDir)}
        title="engines/ を開く"
      >
        engines/ を開く
      </Button>
      {canCreateEnginesDir(enginesDir) && (
        <Button size="sm" onClick={actions.createEnginesDir} disabled={isScanning}>
          engines/ を作成
        </Button>
      )}
      {showsRescan && (
        <Button
          size="sm"
          onClick={actions.rescan}
          isLoading={isScanning}
          aria-label="エンジンのフォルダをもう一度読み込む"
        >
          もう一度読み込む
        </Button>
      )}
    </div>
  );
}
