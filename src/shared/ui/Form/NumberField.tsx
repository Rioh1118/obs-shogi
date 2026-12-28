import type { KeyboardEvent } from "react";
import { Minus, Plus } from "lucide-react";
import "@/shared/ui/Form/NumberField.scss";

type Props = {
  id: string;
  /** 入力欄の名前（`aria-label`）。単位を含める */
  label: string;
  unit: string;
  value: string;
  /** 入力した文字列を、検査しないで渡す */
  onChange: (text: string) => void;
  onStep: (delta: 1 | -1) => void;
  invalid?: boolean;
  disabled?: boolean;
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
  disabled = false,
  describedBy,
}: Props) {
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      onStep(event.key === "ArrowUp" ? 1 : -1);
    }
  };

  return (
    <div className="number-field">
      <div
        className={invalid ? "number-field__box number-field__box--invalid" : "number-field__box"}
      >
        <button
          type="button"
          className="number-field__step"
          aria-label={`${label}を1減らす`}
          onClick={() => onStep(-1)}
          disabled={disabled}
          tabIndex={-1}
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <input
          id={id}
          className="number-field__input"
          inputMode="numeric"
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={disabled}
        />
        <button
          type="button"
          className="number-field__step"
          aria-label={`${label}を1増やす`}
          onClick={() => onStep(1)}
          disabled={disabled}
          tabIndex={-1}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>
      <span className="number-field__unit" aria-hidden="true">
        {unit}
      </span>
    </div>
  );
}
