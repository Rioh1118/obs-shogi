import { useState } from "react";
import type { StudyPosition } from "@/entities/study-positions/model/types";
import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";

type Props = {
  record: StudyPosition;
  isBusy: boolean;
  onDelete: () => void;
};

/** 削除のボタンと、削除の確認 */
export default function DeleteStudyPosition({ record, isBusy, onDelete }: Props) {
  const [isConfirming, setIsConfirming] = useState(false);

  return (
    <>
      <Button tone="danger" onClick={() => setIsConfirming(true)} disabled={isBusy}>
        {"削除"}
      </Button>
      {isConfirming && (
        <ConfirmDialog
          title={`「${record.label || "（タイトルなし）"}」を削除しますか？`}
          subtitle="この操作は取り消せません"
          onConfirm={onDelete}
          onCancel={() => setIsConfirming(false)}
          isLoading={isBusy}
        />
      )}
    </>
  );
}
