import { ExternalLink } from "lucide-react";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";
import Button from "@/shared/ui/Button/Button";

/** エンジンのフォルダにファイルを配置する手順の、公式サイトのガイドを開くボタン。 */
export function GuideLink() {
  const openOfficialSite = useOpenOfficialSite();
  return (
    <div>
      <Button size="sm" onClick={() => openOfficialSite("engineRegister")}>
        <ExternalLink size={14} aria-hidden="true" />
        ガイドを開く
      </Button>
    </div>
  );
}
