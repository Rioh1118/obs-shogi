import type { ReactNode, ButtonHTMLAttributes } from "react";
import "@/shared/ui/IconButton.scss";

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  ariaLabel?: string;
};

function IconButton({ children, className = "", ariaLabel, ...buttonProps }: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      aria-label={ariaLabel}
      {...buttonProps}
    >
      {children}
    </button>
  );
}

export default IconButton;
