import type { ReactNode } from "react";
import "@/shared/ui/DialogContent.scss";

type Props = {
  title: string;
  description?: string;
  children?: ReactNode;
  /** 右下に表示するボタン。キャンセル、確定の順序で渡す */
  actions: ReactNode;
};

/** 見出し、説明、ボタンだけの、小さいダイアログの内容。`Modal` の子として使用する。 */
export function DialogContent({ title, description, children, actions }: Props) {
  return (
    <div className="dialog-content">
      <h2 className="dialog-content__title">{title}</h2>
      {description && <p className="dialog-content__text">{description}</p>}
      {children}
      <div className="dialog-content__actions">{actions}</div>
    </div>
  );
}
