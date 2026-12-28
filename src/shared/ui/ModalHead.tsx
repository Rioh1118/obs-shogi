import type { ReactNode } from "react";
import "@/shared/ui/ModalHead.scss";

type Props = {
  title: ReactNode;
  description?: ReactNode;
  /** `Modal` の `showCloseButton` が真の場合に、真にする。閉じるボタンの幅を空ける */
  closable?: boolean;
  children?: ReactNode;
};

export default function ModalHead({ title, description, closable = false, children }: Props) {
  return (
    <header className={closable ? "modal-head modal-head--closable" : "modal-head"}>
      <div className="modal-head__titles">
        <h2 className="modal-head__title">{title}</h2>
        {description && <p className="modal-head__desc">{description}</p>}
      </div>
      {children && <div className="modal-head__right">{children}</div>}
    </header>
  );
}
