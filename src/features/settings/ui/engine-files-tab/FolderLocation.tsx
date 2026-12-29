import { Copy, FolderOpen, Sparkles } from "lucide-react";

import {
  canCreateEnginesDir,
  canRevealEnginesDir,
  type EnginesDir,
} from "@/entities/engine-files/lib/enginesDir";
import type { EngineFilesActions } from "@/features/settings/model/useEngineFiles";
import { SField, SPath } from "@/features/settings/ui/kit";
import { useCopyText } from "@/shared/lib/useCopyText";
import Button from "@/shared/ui/Button/Button";

type Props = {
  path: string;
  hasRoot: boolean;
  enginesDir: EnginesDir;
  isScanning: boolean;
  actions: EngineFilesActions;
};

export function FolderLocation({ path, hasRoot, enginesDir, isScanning, actions }: Props) {
  const copy = useCopyText();

  return (
    <SField label="場所">
      <div className="engineFolder__location">
        <SPath path={path} placeholder="未設定（選択… からフォルダを選択してください）" />

        <div className="engineFolder__actions">
          <Button tone="accent" size="md" onClick={actions.selectRoot}>
            <FolderOpen size={13} aria-hidden="true" />
            選択…
          </Button>
          <Button
            size="md"
            onClick={actions.openEngineRoot}
            disabled={!hasRoot}
            title="Finder/Explorer で開く"
          >
            開く
          </Button>
          {canCreateEnginesDir(enginesDir) && (
            <Button
              tone="accent"
              size="md"
              onClick={actions.createEnginesDir}
              disabled={isScanning}
            >
              <Sparkles size={13} aria-hidden="true" />
              engines/ を作成
            </Button>
          )}
          <Button
            size="md"
            onClick={actions.openEnginesDir}
            disabled={!canRevealEnginesDir(enginesDir)}
            title="engines/ を開く"
          >
            engines/ を開く
          </Button>
          <Button
            size="md"
            onClick={() => void copy(path, "パスをコピーできませんでした")}
            disabled={!hasRoot}
          >
            <Copy size={13} aria-hidden="true" />
            コピー
          </Button>
        </div>
      </div>
    </SField>
  );
}
