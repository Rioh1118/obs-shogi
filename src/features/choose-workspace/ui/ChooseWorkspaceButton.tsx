import { useState } from "react";
import { FolderOpen } from "lucide-react";
import { useAppConfig } from "@/entities/app-config";
import Button from "@/shared/ui/Button/Button";

type Props = {
  onChosen: (rootDir: string) => void;
  onFailed: (reason: string) => void;
};

/** ワークスペースのフォルダを選択するボタン。選択を取り消した場合は、`onChosen` も `onFailed` も呼び出さない。 */
function ChooseWorkspaceButton({ onChosen, onFailed }: Props) {
  const { chooseRootDir } = useAppConfig();
  const [isChoosing, setIsChoosing] = useState(false);

  const choose = async () => {
    setIsChoosing(true);
    const chosen = await chooseRootDir({ force: true });
    setIsChoosing(false);
    if (!chosen.success) onFailed(chosen.error);
    else if (chosen.data) onChosen(chosen.data);
  };

  return (
    <Button tone="primary" size="lg" disabled={isChoosing} onClick={() => void choose()}>
      <FolderOpen size={18} />
      フォルダを選択…
    </Button>
  );
}

export default ChooseWorkspaceButton;
