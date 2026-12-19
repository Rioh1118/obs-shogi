import type { ReactNode } from "react";
import "@/shared/ui/ControlButton.scss";

type ControlButtonProps = {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string; // ツールチップ用
  /** 切り替えのボタンのとき、いまの状態。渡さなければ切り替えのボタンではない */
  pressed?: boolean;
  className?: string;
};

function ControlButton({
  children,
  onClick,
  disabled = false,
  title,
  pressed,
  className,
}: ControlButtonProps) {
  return (
    <button
      type="button"
      className={className ? `control-button ${className}` : "control-button"}
      onClick={onClick}
      disabled={disabled}
      title={title}
      // 切り替えのボタンは、見えている文字を名前にする。状態で名前を変えず、状態は aria-pressed が伝える
      aria-label={pressed === undefined ? title : undefined}
      aria-pressed={pressed}
    >
      {children}
    </button>
  );
}

export default ControlButton;
