import type { KeyboardEvent } from "react";
import "@/shared/ui/Form/NumberField.scss";

type Props = {
  id: string;
  /** 入力欄の名前（`aria-label`）。単位を含める */
  label: string;
  unit: string;
  value: string;
  /** 入力した文字列を、検査しないで渡す */
  onChange: (text: string) => void;
  /** 上下の矢印キーを押した場合に呼び出す */
  onStep: (delta: 1 | -1) => void;
  invalid?: boolean;
  /** 説明の要素の `id` */
  describedBy?: string;
};

export default function NumberField({
  id,
  label,
  unit,
  value,
  onChange,
  onStep,
  invalid = false,
  describedBy,
}: Props) {
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      onStep(event.key === "ArrowUp" ? 1 : -1);
    }
  };

  return (
    <div className="number-field">
      <input
        id={id}
        className="number-field__input"
        inputMode="numeric"
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <span className="number-field__unit" aria-hidden="true">
        {unit}
      </span>
    </div>
  );
}
