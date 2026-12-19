import type { KeyboardEvent } from "react";
import { Minus, Plus } from "lucide-react";
import "@/shared/ui/Form/NumberField.scss";

type Props = {
  id: string;
  /** 支援技術に読ませる名前。何の数かと単位を入れる（「持ち時間（分）」） */
  label: string;
  /** 枠の外の右に添える単位 */
  unit: string;
  value: string;
  /** 打った文字をそのまま渡す。入れられない値を落とすのは呼ぶ側 */
  onChange: (text: string) => void;
  /** 増減のボタンとキーの上下。1ずつ動かす */
  onStep: (delta: 1 | -1) => void;
  invalid?: boolean;
  disabled?: boolean;
  /** 欄の下の断りの要素の id */
  describedBy?: string;
};

/**
 * 数の欄と増減（design-system の `components/number-field.md`）。打つのが正で、増減は補助。
 *
 * 欄は文字のまま持つ。`type="number"` にしないのは、打ちかけの値（空や全角）をブラウザが黙って捨て、
 * 呼ぶ側が直前の値と見分けられないため。
 */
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
