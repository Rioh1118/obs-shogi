import { Copy, FolderOpen } from "lucide-react";

import { useAppConfig } from "@/entities/app-config";
import { SPath, SSection } from "@/features/settings/ui/kit";
import { useCopyText } from "@/shared/lib/useCopyText";
import Button from "@/shared/ui/Button/Button";

export default function WorkspaceRootSection() {
  const { config, isLoading, chooseRootDir } = useAppConfig();
  const copy = useCopyText();
  const rootDir = config!.root_dir!;

  const change = async () => {
    const picked = await chooseRootDir({ force: true });
    if (picked) window.location.reload();
  };

  return (
    <SSection title="棋譜のフォルダ">
      <div className="wsTab__pathRow">
        <SPath path={rootDir} />
        <Button
          onClick={() => void copy(rootDir, "パスをコピーできませんでした")}
          disabled={isLoading}
        >
          <Copy size={14} aria-hidden="true" />
          コピー
        </Button>
      </div>

      <div className="wsTab__change">
        <Button onClick={() => void change()} isLoading={isLoading}>
          <FolderOpen size={14} aria-hidden="true" />
          別のフォルダに変更…
        </Button>
        <p className="wsTab__note">アプリを読み込み直します。棋譜のファイルは変わりません。</p>
      </div>
    </SSection>
  );
}
