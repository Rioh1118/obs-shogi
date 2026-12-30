import { useId, type KeyboardEvent } from "react";
import { moveRovingFocus } from "@/shared/lib/rovingFocus";
import "@/shared/ui/Form/Segment.scss";

type SegmentProps<T extends string> = {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** ラベルを、スクリーンリーダーだけに伝えるかどうか */
  hidesLabel?: boolean;
};

/** 2つから5つの短い選択肢から、1つを選択する入力欄。矢印キーでも選択を変更できる。 */
function Segment<T extends string>({
  label,
  options,
  value,
  onChange,
  hidesLabel = false,
}: SegmentProps<T>) {
  const labelId = useId();

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = moveRovingFocus(e, "radio");
    if (next !== null) onChange(options[next].value);
  };

  return (
    <div className="form__field">
      {!hidesLabel && (
        <span id={labelId} className="form__label">
          {label}
        </span>
      )}
      <div
        className="form__segment"
        role="radiogroup"
        aria-label={hidesLabel ? label : undefined}
        aria-labelledby={hidesLabel ? undefined : labelId}
        onKeyDown={handleKeyDown}
      >
        {options.map((option) => {
          const isOn = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isOn}
              tabIndex={isOn ? 0 : -1}
              className={`form__segment-item${isOn ? " is-on" : ""}`}
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default Segment;
