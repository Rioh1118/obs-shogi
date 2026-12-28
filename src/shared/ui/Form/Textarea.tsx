import type { Ref, TextareaHTMLAttributes } from "react";

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  ref?: Ref<HTMLTextAreaElement>;
};

function Textarea({ label, id, ...props }: TextareaProps) {
  return (
    <div className="form__field">
      <label htmlFor={id} className="form__label">
        {label}
      </label>
      <textarea className="form__textarea" id={id} {...props} />
    </div>
  );
}

export default Textarea;
