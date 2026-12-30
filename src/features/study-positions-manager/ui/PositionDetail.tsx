import { FilePlus, Pencil, Trash2 } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { useCommandKey, withKey } from "@/entities/keybinding";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import PositionBoard from "@/entities/position/ui/PositionBoard";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import { titleOf } from "@/features/study-positions-manager/lib/positionTitle";
import {
  PositionEdit,
  type EditProgress,
} from "@/features/study-positions-manager/ui/PositionEdit";
import { PositionFacts } from "@/features/study-positions-manager/ui/PositionFacts";
import { useScrollMore } from "@/shared/lib/useScrollMore";
import Button from "@/shared/ui/Button/Button";
import IconButton from "@/shared/ui/IconButton";
import "@/features/study-positions-manager/ui/PositionDetail.scss";

type Props = {
  position: StudyPosition;
  isEditing: boolean;
  kifuList: ReactNode;
  onCreateKifu: () => void;
  onEdit: () => void;
  onEditProgress: (progress: EditProgress) => void;
  onEditClose: () => void;
  onDelete: () => void;
};

export default function PositionDetail({
  position,
  isEditing,
  kifuList,
  onCreateKifu,
  onEdit,
  onEditProgress,
  onEditClose,
  onDelete,
}: Props) {
  const { id, sfen } = position;
  const editKey = useCommandKey("studyPositions.edit");
  const preview = useMemo(() => buildPreviewDataFromSfen(sfen), [sfen]);
  const sideRef = useScrollMore<HTMLDivElement>();

  return (
    <div className="sp-detail">
      <header className="sp-detail__head">
        <h3 className="sp-detail__title">{titleOf(position)}</h3>
        {!isEditing && (
          <div className="sp-detail__actions">
            <Button onClick={onCreateKifu}>
              <FilePlus size={16} aria-hidden="true" />
              棋譜を作成
            </Button>
            <Button onClick={onEdit} title={editKey ? withKey("編集", editKey) : undefined}>
              <Pencil size={16} aria-hidden="true" />
              編集
            </Button>
            <IconButton ariaLabel="削除" title="削除" onClick={onDelete}>
              <Trash2 size={16} aria-hidden="true" />
            </IconButton>
          </div>
        )}
      </header>

      <div className="sp-detail__body">
        {preview ? (
          <PositionBoard position={preview} />
        ) : (
          <p className="sp-detail__noBoard">この局面を表示できません</p>
        )}
        <div className="sp-detail__side" key={id} ref={sideRef}>
          {isEditing ? (
            <PositionEdit position={position} onProgress={onEditProgress} onClose={onEditClose} />
          ) : (
            <PositionFacts position={position} kifuList={kifuList} />
          )}
        </div>
      </div>
    </div>
  );
}
