import type { ReactNode } from "react";
import { describeFsError, fsErrorTier, type FsError } from "@/entities/file-tree/api/error";
import SoftBreakText from "@/shared/ui/SoftBreakText";
import "@/entities/file-tree/ui/FsErrorView.scss";

type Props = {
  error: FsError;
  /** 失敗した操作を示す文。指定した場合は、背景を表示しない */
  title?: string;
  /** 失敗の文の下に表示するボタン */
  actions?: ReactNode;
};

/**
 * ファイルの操作の失敗と、棋譜の読み込みの失敗を表示する。
 *
 * TODO(#277): 通知の種類とボタンの表示が、`shared/ui/notification` の `Notice` と重複している。
 * `Notice` には `details` を表示する領域がない
 */
export default function FsErrorView({ error, title, actions }: Props) {
  const tier = fsErrorTier(error.code);
  const detail = [error.code, error.message, error.cause].filter(Boolean).join("\n");

  return (
    <div className={`fsError fsError--${tier}${title ? " fsError--titled" : ""}`}>
      <div className="fsError__message" role="alert">
        {title && <p className="fsError__title">{title}</p>}
        <p className="fsError__lead">{describeFsError(error.code)}</p>
        {error.path && (
          <p className="fsError__path">
            <SoftBreakText text={error.path} />
          </p>
        )}
      </div>

      <details className="fsError__detail">
        <summary>技術的な詳細</summary>
        <pre className="fsError__raw">{detail}</pre>
      </details>

      {actions && <div className="fsError__actions">{actions}</div>}
    </div>
  );
}
