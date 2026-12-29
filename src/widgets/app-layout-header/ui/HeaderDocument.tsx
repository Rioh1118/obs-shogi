import { FilePen } from "lucide-react";
import type { HeaderCenterInfo } from "@/widgets/app-layout-header/model/useHeaderCenterInfo";
import { HeaderIconButton } from "@/widgets/app-layout-header/ui/HeaderIconButton";

type Props = {
  info: HeaderCenterInfo;
  onEdit: () => void;
};

/** 盤に表示している棋譜の名前と、棋譜の情報を編集するボタン。 */
export function HeaderDocument({ info, onEdit }: Props) {
  return (
    <div className="app-header__doc" title={info.tooltip}>
      <span
        className={`app-header__filename ${info.hasKifu ? "" : "app-header__filename--none"}`}
        title={info.fileTitle}
      >
        {info.fileLabel}
      </span>
      {info.hasKifu && (
        <HeaderIconButton
          className="app-header__edit"
          command="kifuHeader.open"
          label="棋譜の情報を編集"
          icon={FilePen}
          onClick={onEdit}
        />
      )}
    </div>
  );
}
