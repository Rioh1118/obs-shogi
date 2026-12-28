import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import "@/shared/ui/Button/Button.scss";

/** 使用する条件は `design-system/design_system/components/button.md` に記載している */
export type ButtonTone = "primary" | "accent" | "neutral" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: ButtonTone;
  size?: ButtonSize;
  motion?: boolean;
  /** 処理の実行中を示す。ボタンを無効にするので、フォーカスを失う */
  isLoading?: boolean;
  /** 処理の実行中を示す。ボタンを無効にしないので、二重の実行は、呼び出し側が防ぐ */
  busy?: boolean;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
};

export default function Button({
  tone = "neutral",
  size = "md",
  motion = true,
  isLoading = false,
  busy = false,
  ref,
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const classes = [
    "uiBtn",
    `uiBtn--${tone}`,
    `uiBtn--${size}`,
    motion ? "uiBtn--motion" : null,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      ref={ref}
      type="button"
      className={classes}
      disabled={disabled || isLoading}
      aria-busy={isLoading || busy || undefined}
      {...rest}
    >
      {(isLoading || busy) && <span className="uiBtn__spinner" aria-hidden="true" />}
      <span className="uiBtn__label">{children}</span>
    </button>
  );
}
