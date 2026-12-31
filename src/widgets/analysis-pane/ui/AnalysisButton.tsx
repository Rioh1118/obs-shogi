import type { LucideIcon } from "lucide-react";

type Props = {
  icon: LucideIcon;
  /** 操作の名前。幅が足りない場合は、画面に表示しないで、スクリーンリーダーだけが読み上げる。 */
  label: string;
  /** 状態によって変わる名前のうち、最も長い名前。名前が変わっても、ボタンの幅を変えない場合に指定する。 */
  widestLabel?: string;
  /** ポインタを重ねた場合に表示する文。キーまたは押せない理由を加える場合に指定する。 */
  title?: string;
  /** 2つの状態を切り替えるボタンの、現在の状態。 */
  pressed?: boolean;
  /** 作業画面の隣にパネルを開くボタンの、パネルの状態。 */
  expanded?: boolean;
  /** アイコンを塗りつぶす場合に true にする。 */
  filled?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

/** 検討と、盤の局面を使用する操作のボタン。 */
export function AnalysisButton({
  icon: Icon,
  label,
  widestLabel,
  title = label,
  pressed,
  expanded,
  filled = false,
  disabled,
  onClick,
}: Props) {
  return (
    <button
      type="button"
      className="analysis-button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={pressed}
      aria-expanded={expanded}
    >
      <Icon size={16} fill={filled ? "currentColor" : "none"} aria-hidden="true" />
      <span className="analysis-button__label" data-widest={widestLabel}>
        {label}
      </span>
    </button>
  );
}
