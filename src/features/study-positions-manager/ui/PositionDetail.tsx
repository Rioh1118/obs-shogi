import { useCallback, useMemo, useState } from "react";

import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import { useCommandKey, withKey } from "@/entities/keybinding";
import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import ModalFoot from "@/shared/ui/ModalFoot";
import { formatDate } from "@/shared/lib/date";
import {
  studyPositionStateLabel,
  type StudyPosition,
} from "@/entities/study-positions/model/types";
import "@/features/study-positions-manager/ui/PositionDetail.scss";

type Props = {
  position: StudyPosition | null;
  onSearch: (sfen: string) => void;
  onEdit: (sfen: string) => void;
  onCreateKifu: (sfen: string) => void;
  onDelete: (id: string) => Promise<void>;
};

export default function PositionDetail({
  position,
  onSearch,
  onEdit,
  onCreateKifu,
  onDelete,
}: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const editKey = useCommandKey("studyPositions.edit");
  const searchKey = useCommandKey("studyPositions.searchPosition");

  // 選んだ局面が変わったら削除の確認を閉じる。確認の題は前の局面のまま、消すのは新しい局面になる
  const posId = position?.id;
  const [prevPosId, setPrevPosId] = useState<string | undefined>(posId);
  if (posId !== prevPosId) {
    setPrevPosId(posId);
    setConfirmDelete(false);
  }

  const previewData = useMemo(() => {
    if (!position) return null;
    return buildPreviewDataFromSfen(position.sfen);
  }, [position]);

  const handleDelete = useCallback(async () => {
    if (!position || isDeleting) return;
    setIsDeleting(true);
    try {
      await onDelete(position.id);
      setConfirmDelete(false);
    } catch (e) {
      console.error("[PositionDetail] delete failed:", e);
    } finally {
      setIsDeleting(false);
    }
  }, [position, isDeleting, onDelete]);

  if (!position) {
    return (
      <div className="sp-detail sp-detail--empty">
        <p className="sp-detail__emptyText">{"局面を選択してください"}</p>
      </div>
    );
  }

  const displayLabel = position.label || "（タイトルなし）";

  return (
    <div className="sp-detail">
      <div className="sp-detail__main">
        <div className="sp-detail__preview">
          <PositionPreviewPane previewData={previewData} />
        </div>

        <div className="sp-detail__meta">
          <h3 className="sp-detail__label">{displayLabel}</h3>
          <p className="sp-detail__facts">
            <span className="sp-detail__state">{studyPositionStateLabel(position.state)}</span>
            <span>{formatDate(position.updatedAt)} 更新</span>
          </p>
          {position.tags.length > 0 && (
            <p className="sp-detail__facts">
              {position.tags.map((tag) => (
                <span key={tag} className="sp-detail__tag">
                  #{tag}
                </span>
              ))}
            </p>
          )}
          {position.description && <p className="sp-detail__memo">{position.description}</p>}
        </div>
      </div>

      <ModalFoot
        start={
          <Button tone="danger" onClick={() => setConfirmDelete(true)}>
            {"削除"}
          </Button>
        }
      >
        {/* 文言は見えているので、キーが無ければ説明を出さない */}
        <Button
          onClick={() => onEdit(position.sfen)}
          title={editKey ? withKey("編集", editKey) : undefined}
        >
          {"編集"}
        </Button>
        <Button onClick={() => onCreateKifu(position.sfen)}>{"棋譜を作成"}</Button>
        <Button
          tone="accent"
          onClick={() => onSearch(position.sfen)}
          title={searchKey ? withKey("局面検索", searchKey) : undefined}
        >
          {"局面検索"}
        </Button>
      </ModalFoot>

      {confirmDelete && (
        <ConfirmDialog
          title={`「${displayLabel}」を削除しますか？`}
          subtitle="この操作は取り消せません"
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
          isLoading={isDeleting}
        />
      )}
    </div>
  );
}
