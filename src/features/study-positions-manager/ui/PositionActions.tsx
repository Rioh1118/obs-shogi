import { useState } from "react";
import { useCommandKey, withKey } from "@/entities/keybinding";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import ModalFoot from "@/shared/ui/ModalFoot";

/** 課題局面を対象にして開くモーダル */
export type PositionTask = "position-search" | "study-position-save" | "sfen-kifu-create";

type Props = {
  position: StudyPosition;
  title: string;
  onOpenTask: (task: PositionTask, sfen: string) => void;
  onDelete: (id: string) => Promise<void>;
};

export default function PositionActions({ position, title, onOpenTask, onDelete }: Props) {
  const { id, sfen } = position;
  const editKey = useCommandKey("studyPositions.edit");
  const searchKey = useCommandKey("studyPositions.searchPosition");

  const [isConfirming, setIsConfirming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // `key` で作り直すと、選択を移動した時点で、ボタンのフォーカスが失われて、矢印キーが動作しなくなる。
  const [shownId, setShownId] = useState(id);
  if (id !== shownId) {
    setShownId(id);
    setIsConfirming(false);
  }

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await onDelete(id);
      setIsConfirming(false);
    } catch (e) {
      console.error("[PositionActions] delete failed:", e);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <ModalFoot
        start={
          <Button tone="danger" onClick={() => setIsConfirming(true)}>
            {"削除"}
          </Button>
        }
      >
        <Button
          onClick={() => onOpenTask("study-position-save", sfen)}
          title={editKey ? withKey("編集", editKey) : undefined}
        >
          {"編集"}
        </Button>
        <Button onClick={() => onOpenTask("sfen-kifu-create", sfen)}>{"棋譜を作成"}</Button>
        <Button
          tone="accent"
          onClick={() => onOpenTask("position-search", sfen)}
          title={searchKey ? withKey("局面検索", searchKey) : undefined}
        >
          {"局面検索"}
        </Button>
      </ModalFoot>

      {isConfirming && (
        <ConfirmDialog
          title={`「${title}」を削除しますか？`}
          subtitle="この操作は取り消せません"
          onConfirm={handleDelete}
          onCancel={() => setIsConfirming(false)}
          isLoading={isDeleting}
        />
      )}
    </>
  );
}
