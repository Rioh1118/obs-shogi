import type { ReactNode } from "react";
import "@/shared/ui/ModalFoot.scss";

type Props = {
  start?: ReactNode;
  children?: ReactNode;
};

export default function ModalFoot({ start, children }: Props) {
  return (
    <footer className="modal-foot">
      {start && <div className="modal-foot__start">{start}</div>}
      {children && <div className="modal-foot__actions">{children}</div>}
    </footer>
  );
}
