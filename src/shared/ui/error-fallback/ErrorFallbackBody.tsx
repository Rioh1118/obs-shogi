import type { ReactNode } from "react";
import "@/shared/ui/error-fallback/ErrorFallbackBody.scss";

export const RETRY_LABEL = "再表示";

export type ErrorFallbackBodyProps = {
  label: string;
  error: unknown;
  reset: () => void;
  /** 利用者が次に実行する操作の説明。`reset` で回復しない場合の操作を記載する */
  hint?: ReactNode;
  /** `RETRY_LABEL` のボタンの隣に表示する `ErrorFallbackAction` */
  extraActions?: ReactNode;
  /** ボタンの操作の結果を表示する要素 */
  afterAction?: ReactNode;
};

export function ErrorFallbackBody({
  label,
  error,
  reset,
  hint,
  extraActions,
  afterAction,
}: ErrorFallbackBodyProps) {
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : "";

  return (
    <div className="error-fallback">
      <p>{label}を表示できませんでした。</p>
      {detail && <p className="error-fallback__detail">技術的な内容: {detail}</p>}
      {hint && <p className="error-fallback__hint">{hint}</p>}
      <div className="error-fallback__actions">
        <ErrorFallbackAction onClick={reset}>{RETRY_LABEL}</ErrorFallbackAction>
        {extraActions}
      </div>
      {afterAction}
    </div>
  );
}

type ErrorFallbackActionProps = {
  /** reject した場合は、`console.error` に出力するだけである。利用者への表示は、呼び出し側が実行する */
  onClick: () => void | Promise<void>;
  secondary?: boolean;
  children: ReactNode;
};

export function ErrorFallbackAction({
  onClick,
  secondary = false,
  children,
}: ErrorFallbackActionProps) {
  const run = () => {
    const result = onClick();
    if (result) {
      void result.catch((cause: unknown) => {
        console.error("[ErrorFallbackAction] 出口が失敗:", cause);
      });
    }
  };

  return (
    <button
      type="button"
      className={`error-fallback__action${secondary ? " error-fallback__action--secondary" : ""}`}
      onClick={run}
    >
      {children}
    </button>
  );
}
