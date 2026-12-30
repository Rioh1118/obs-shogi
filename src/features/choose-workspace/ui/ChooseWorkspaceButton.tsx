import { useState } from "react";
import { FolderOpen } from "lucide-react";
import { useAppConfig } from "@/entities/app-config";
import Button from "@/shared/ui/Button/Button";

/** ワークスペースのフォルダを選択するボタン。`onChosen` は、選択を取り消した場合と失敗した場合には呼び出さない。 */
function ChooseWorkspaceButton({ onChosen }: { onChosen: (rootDir: string) => void }) {
  const { chooseRootDir } = useAppConfig();
  const [isChoosing, setIsChoosing] = useState(false);

  const choose = async () => {
    setIsChoosing(true);
    const rootDir = await chooseRootDir({ force: true });
    setIsChoosing(false);
    if (rootDir) onChosen(rootDir);
  };

  return (
    <Button tone="primary" size="lg" disabled={isChoosing} onClick={() => void choose()}>
      <FolderOpen size={18} />
      フォルダを選択…
    </Button>
  );
}

export default ChooseWorkspaceButton;
