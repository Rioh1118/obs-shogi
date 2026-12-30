import type { ReactNode } from "react";
import Button from "@/shared/ui/Button/Button";

type Props = {
  title: string;
  children: ReactNode;
  onBack: () => void;
};

/** 課題局面を1つも表示できない場合に、詳細の位置に表示する文。 */
export function StudyPositionsMessage({ title, children, onBack }: Props) {
  return (
    <div className="sp-manager__message">
      <h3 className="sp-manager__messageTitle">{title}</h3>
      {children}
      <Button tone="primary" onClick={onBack}>
        作業画面に戻る
      </Button>
    </div>
  );
}
