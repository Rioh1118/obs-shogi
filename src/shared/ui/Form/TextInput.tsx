import type { InputHTMLAttributes, Ref } from "react";

type TextInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: string;
  type?: "text" | "date" | "email";
  /** 現在の値についての問題のメッセージ */
  problem?: string | null;
  ref?: Ref<HTMLInputElement>;
};

function TextInput({ label, id, type = "text", problem = null, ...props }: TextInputProps) {
  const problemId = `${id}-problem`;

  return (
    <div className="form__field">
      <label htmlFor={id} className="form__label">
        {label}
      </label>
      <input
        type={type}
        className="form__input"
        id={id}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? problemId : undefined}
        {...props}
      />
      {problem && (
        <p className="form__problem" id={problemId} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

export default TextInput;
