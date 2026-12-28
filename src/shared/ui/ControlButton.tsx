import type { ReactNode } from "react";
import "@/shared/ui/ControlButton.scss";

type ControlButtonProps = {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  /** 切り替えのボタンの状態。省略した場合は、切り替えのボタンとして扱わない */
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
      aria-label={pressed === undefined ? title : undefined}
      aria-pressed={pressed}
    >
      {children}
    </button>
  );
}

export default ControlButton;
