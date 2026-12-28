import type { InputHTMLAttributes, ReactNode } from "react";
import "@/features/settings/ui/kit/SCheckbox.scss";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & {
  children: ReactNode;
  note?: string;
};

export default function SCheckbox({ children, note, ...input }: Props) {
  return (
    <label className="sui-check">
      <input type="checkbox" className="sui-check__box" {...input} />
      <span className="sui-check__label">{children}</span>
      {note && <span className="sui-check__note">{note}</span>}
    </label>
  );
}
