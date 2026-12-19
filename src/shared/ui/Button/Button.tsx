import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import "@/shared/ui/Button/Button.scss";

/**
 * 背景の色と文字色を決める。それ以外の軸とは独立している。
 *
 * `primary` は確定（画面を閉じて結果を残す）で1画面に1つ。`accent` はその場の次の一手。
 * `neutral` は戻す・閉じる操作。
 */
export type ButtonTone = "primary" | "accent" | "neutral" | "danger";
/** 高さと左右の余白をまとめて決める。 */
export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: ButtonTone;
  size?: ButtonSize;
  /** 押下の沈み込み。並べて何度も押す場所では切る */
  motion?: boolean;
  /** 処理中。押せなくしたうえで、待っていることを支援技術にも伝える */
  isLoading?: boolean;
  /**
   * 処理中。**押せなくはしない。**
   *
   * フォーカス中の要素が `disabled` になるとブラウザは blur し、行き先は `<body>`。
   * モーダルの中は `Modal` が引き戻すが、外（トースト・バナー・インライン）には
   * 引き戻す仕組みが無いので、キーボードの利用者は居場所を失う。
   * 二重起動を止める必要があるなら、押した側で弾くこと
   */
  busy?: boolean;
  /** 流れが終わった後に焦点を戻す先として使う（フォルダの欄の「選択…」） */
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
};

/**
 * アプリ共通のボタン。
 *
 * **明るい背景の上には置かない。** 対話の背景は暗い側を既定にしてあるので、
 * 明暗の2系統を持たない。明るい背景が要る画面が出たら、そのときに軸を足す。
 */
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
