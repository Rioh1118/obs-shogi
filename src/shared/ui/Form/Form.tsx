import type { FormEvent, FormHTMLAttributes, ReactNode } from "react";
import ModalFoot from "@/shared/ui/ModalFoot";
import "@/shared/ui/Form/Form.scss";

type FormProps = FormHTMLAttributes<HTMLFormElement> & {
  children: ReactNode;
  /** スクロールしない、下端のボタンの行 */
  foot: ReactNode;
  onSubmit: (e: FormEvent) => Promise<void>;
};

function Form({ children, foot, onSubmit, ...props }: FormProps) {
  return (
    <form className="form" onSubmit={onSubmit} {...props}>
      <div className="form__fields">{children}</div>
      <ModalFoot>{foot}</ModalFoot>
    </form>
  );
}

export default Form;
