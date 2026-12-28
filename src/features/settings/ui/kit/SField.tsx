import type { ReactNode } from "react";
import "@/features/settings/ui/kit/SField.scss";

import { cx } from "@/features/settings/lib/cx";

type Props = {
  label?: ReactNode;
  description?: ReactNode;
  hint?: ReactNode;
  /** 入力の誤り。指定した場合は、`hint` の代わりに表示して、スクリーンリーダーに通知する */
  error?: ReactNode;
  right?: ReactNode;
  inline?: boolean;
  children: ReactNode;
};

export default function SField({
  label,
  description,
  hint,
  error,
  right,
  inline = false,
  children,
}: Props) {
  return (
    <div className={cx("sui-field", inline && "sui-field--inline")}>
      {(label || right) && (
        <div className="sui-field__head">
          {label && <label className="sui-field__label">{label}</label>}
          {right && <div className="sui-field__right">{right}</div>}
        </div>
      )}

      {description && <div className="sui-field__desc">{description}</div>}

      <div className="sui-field__control">{children}</div>

      {error ? (
        <div className="sui-field__error" role="alert">
          {error}
        </div>
      ) : (
        hint && <div className="sui-field__hint">{hint}</div>
      )}
    </div>
  );
}
