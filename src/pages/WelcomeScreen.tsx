import { FilePlus, Swords } from "lucide-react";
import { useFileTree, type FileTreeNode } from "@/entities/file-tree";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Button from "@/shared/ui/Button/Button";
import "@/pages/WelcomeScreen.scss";

const FORMATS = KIFU_FORMAT_OPTIONS.map((option) => `.${option.value}`).join("、");

function hasKifuFile(folder: FileTreeNode): boolean {
  return (folder.children ?? []).some((node) => !node.isDirectory || hasKifuFile(node));
}

/** 棋譜を開いていない間に、盤とドックの代わりに表示する画面。 */
function WelcomeScreen() {
  const { fileTree } = useFileTree();
  const { openModal } = useURLParams();
  const createKey = useCommandKey("kifu.create");
  const playKey = useCommandKey("game.start");
  const isEmpty = fileTree !== null && !hasKifuFile(fileTree);

  return (
    <div className="welcome-screen">
      <h2 className="welcome-screen__title">
        {isEmpty ? "このフォルダには、まだ棋譜がありません" : "左の一覧から棋譜を選択してください"}
      </h2>
      <p className="welcome-screen__description">
        {isEmpty
          ? `棋譜を作成するか、${FORMATS} のファイルをフォルダに入れてください。`
          : "選択すると、盤と指し手を表示します。"}
      </p>
      <div className="welcome-screen__actions">
        <Button
          tone={isEmpty ? "primary" : undefined}
          title={createKey ? withKey("棋譜を作成", createKey) : undefined}
          onClick={() => openModal("create-file")}
        >
          <FilePlus size={16} />
          棋譜を作成
        </Button>
        <Button
          title={playKey ? withKey("対局を始める", playKey) : undefined}
          onClick={() => openModal("game-start")}
        >
          <Swords size={16} />
          対局を始める
        </Button>
      </div>
    </div>
  );
}

export default WelcomeScreen;
