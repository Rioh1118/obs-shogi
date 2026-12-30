import { useMemo } from "react";

import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import {
  studyPositionStateLabel,
  type StudyPosition,
} from "@/entities/study-positions/model/types";
import { formatDate } from "@/shared/lib/date";
import PositionActions, {
  type PositionTask,
} from "@/features/study-positions-manager/ui/PositionActions";
import "@/features/study-positions-manager/ui/PositionDetail.scss";

type Props = {
  position: StudyPosition | null;
  onOpenTask: (task: PositionTask, sfen: string) => void;
  onDelete: (id: string) => Promise<void>;
};

export default function PositionDetail({ position, onOpenTask, onDelete }: Props) {
  const sfen = position?.sfen;
  const previewData = useMemo(
    () => (sfen === undefined ? null : buildPreviewDataFromSfen(sfen)),
    [sfen],
  );

  if (!position) {
    return (
      <div className="sp-detail sp-detail--empty">
        <p className="sp-detail__emptyText">{"局面を選択してください"}</p>
      </div>
    );
  }

  const title = position.label || "（タイトルなし）";

  return (
    <div className="sp-detail">
      <div className="sp-detail__main">
        <div className="sp-detail__preview">
          <PositionPreviewPane previewData={previewData} />
        </div>

        <div className="sp-detail__meta">
          <h3 className="sp-detail__label">{title}</h3>
          <p className="sp-detail__facts">
            <span className="sp-detail__state">{studyPositionStateLabel(position.state)}</span>
            <span>{formatDate(position.updatedAt)} 更新</span>
          </p>
          {position.tags.length > 0 && (
            <p className="sp-detail__facts">
              {position.tags.map((tag) => (
                <span key={tag} className="sp-detail__tag" title={tag}>
                  #{tag}
                </span>
              ))}
            </p>
          )}
          {position.description && <p className="sp-detail__memo">{position.description}</p>}
        </div>
      </div>

      <PositionActions
        position={position}
        title={title}
        onOpenTask={onOpenTask}
        onDelete={onDelete}
      />
    </div>
  );
}
