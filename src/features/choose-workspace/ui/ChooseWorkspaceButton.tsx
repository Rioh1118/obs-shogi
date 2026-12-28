import { FolderOpen } from "lucide-react";
import { useAppConfig } from "@/entities/app-config";
import Button from "@/shared/ui/Button/Button";

/** ワークスペースのフォルダを選択するボタン。`onChosen` は、選択を取り消した場合と失敗した場合には呼び出さない。 */
function ChooseWorkspaceButton({ onChosen }: { onChosen: (rootDir: string) => void }) {
  const { chooseRootDir } = useAppConfig();

  return (
    <Button
      tone="primary"
      size="lg"
      onClick={() => {
        void chooseRootDir({ force: true }).then((rootDir) => {
          if (rootDir) onChosen(rootDir);
        });
      }}
    >
      <FolderOpen size={18} />
      フォルダを選択
    </Button>
  );
}

export default ChooseWorkspaceButton;
