import { useState } from "react";
import { Copy, FolderOpen } from "lucide-react";

import { useAppConfig } from "@/entities/app-config";
import { SPath, SSection } from "@/features/settings/ui/kit";
import { useCopyText } from "@/shared/lib/useCopyText";
import Button from "@/shared/ui/Button/Button";
import InlineNotice from "@/shared/ui/notification/InlineNotice";

export default function WorkspaceRootSection() {
  const { config, isLoading, chooseRootDir } = useAppConfig();
  const copy = useCopyText();
  const rootDir = config!.root_dir!;

  const [changeError, setChangeError] = useState<string | null>(null);

  const change = async () => {
    const picked = await chooseRootDir({ force: true });
    setChangeError(picked.success ? null : picked.error);
    if (picked.success && picked.data) window.location.reload();
  };

  return (
    <SSection title="棋譜のフォルダ">
      {changeError && (
        <InlineNotice
          tier="warning"
          title="ワークスペースを変更できませんでした"
          body={`設定のフォルダに書き込めるかどうかを確認して、もう一度選択してください。（${changeError}）`}
        />
      )}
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
