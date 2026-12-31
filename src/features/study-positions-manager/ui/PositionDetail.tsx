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
import InlineNotice from "@/shared/ui/notification/InlineNotice";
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
            <Button onClick={onCreateKifu} disabled={!preview}>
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
          <InlineNotice
            tier="danger"
            title="局面を読み取れませんでした"
            body="保存されている局面の値が正しくないため、盤の表示と棋譜の作成はできません。タイトル、状態、タグ、メモは編集できます。不要な場合は削除してください。"
          />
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
