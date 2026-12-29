import type { ReactNode } from "react";

type Props = {
  id: string;
  /** 開始の行は 0 である。 */
  index: number;
  text: string;
  selected: boolean;
  onSelect: () => void;
  /** 指し手の後に追加するセル。 */
  children?: ReactNode;
};

export default function TrialRow({ id, index, text, selected, onSelect, children }: Props) {
  return (
    <div
      id={id}
      role="row"
      aria-selected={selected}
      className={`trial-row${selected ? " trial-row--active" : ""}`}
      onClick={onSelect}
    >
      <div className="trial-row__num" role="gridcell">
        {index === 0 ? "" : index}
      </div>
      <div className="trial-row__text" role="gridcell">
        {text}
      </div>
      {children}
    </div>
  );
}
