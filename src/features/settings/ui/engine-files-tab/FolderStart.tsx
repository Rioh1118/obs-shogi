import { FolderOpen } from "lucide-react";
import { FolderRules } from "@/features/settings/ui/engine-files-tab/FolderRules";
import { GuideLink } from "@/features/settings/ui/engine-files-tab/GuideLink";
import Button from "@/shared/ui/Button/Button";
import "@/features/settings/ui/engine-files-tab/EngineFolderSection.scss";

/** エンジンのフォルダを選択していない場合に、プリセットの一覧の位置に表示する案内。 */
export function FolderStart({ onSelect }: { onSelect: () => void }) {
  return (
    <section className="engineFolder engineFolder--start">
      <h3 className="engineFolder__startTitle">エンジンのフォルダを選択してください</h3>
      <p className="engineFolder__startDesc">
        エンジン、評価関数、定跡を入れるフォルダを1つ選択すると、検討を始める準備ができます。空のフォルダも選択できます。
      </p>
      <div>
        <Button tone="primary" size="lg" onClick={onSelect}>
          <FolderOpen size={18} aria-hidden="true" />
          フォルダを選択…
        </Button>
      </div>
      <FolderRules />
      <GuideLink />
    </section>
  );
}
