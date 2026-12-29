import type { LucideIcon } from "lucide-react";

type Props = {
  icon: LucideIcon;
  /** 操作の名前。スクリーンリーダーが読み上げる。 */
  label: string;
  /** ポインタを重ねた場合に表示する文。キーまたは押せない理由を加える場合に指定する。 */
  title?: string;
  /** 2つの状態を切り替えるボタンの、現在の状態。 */
  pressed?: boolean;
  /** アイコンを塗りつぶす場合に true にする。 */
  filled?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

/** ドックの見出しの、アイコンのボタン。 */
export function AnalysisIconButton({
  icon: Icon,
  label,
  title = label,
  pressed,
  filled = false,
  disabled,
  onClick,
}: Props) {
  return (
    <button
      className="analysis-controls__iconBtn"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={label}
      aria-pressed={pressed}
    >
      <Icon className="analysis-controls__icon" fill={filled ? "currentColor" : "none"} />
    </button>
  );
}
