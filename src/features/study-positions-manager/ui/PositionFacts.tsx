import type { ReactNode } from "react";
import {
  studyPositionStateLabel,
  type StudyPosition,
} from "@/entities/study-positions/model/types";
import { tesuuTextOf } from "@/features/study-positions-manager/lib/tesuuText";
import { formatDate } from "@/shared/lib/date";

type Props = {
  position: StudyPosition;
  /** 局面がある棋譜の一覧 */
  kifuList: ReactNode;
};

export function PositionFacts({ position, kifuList }: Props) {
  const tesuuText = tesuuTextOf(position.sfen);

  return (
    <>
      <p className="sp-detail__labels">
        <span className="sp-detail__state">{studyPositionStateLabel(position.state)}</span>
        {position.tags.map((tag) => (
          <span key={tag} className="sp-detail__tag">
            {tag}
          </span>
        ))}
      </p>
      {position.description ? (
        <p className="sp-detail__memo">{position.description}</p>
      ) : (
        <p className="sp-detail__meta">メモはありません</p>
      )}
      <p className="sp-detail__meta">
        {tesuuText && <span>{tesuuText}</span>}
        <span>更新 {formatDate(position.updatedAt)}</span>
      </p>
      {kifuList}
    </>
  );
}
