import type { ReactNode } from "react";
import { cx } from "@/features/settings/lib/cx";
import "@/features/settings/ui/kit/SRadioGroup.scss";

type SRadioOption = {
  value: string;
  label: ReactNode;
  description?: ReactNode;
};

type Layout = "list" | "card" | "segment";

type Props = {
  name: string;
  options: SRadioOption[];
  value: string;
  onChange: (value: string) => void;

  layout?: Layout;
};

export default function SRadioGroup({ name, options, value, onChange, layout = "list" }: Props) {
  return (
    <div className="sui-radio" data-layout={layout} role="radiogroup">
      {options.map((o) => {
        const checked = o.value === value;

        return (
          <label
            key={o.value}
            className={cx("sui-radio__item", layout === "segment" && "sui-radio__item--segment")}
            data-checked={checked ? "true" : "false"}
          >
            <input
              className="sui-radio__input"
              type="radio"
              name={name}
              value={o.value}
              checked={checked}
              onChange={(e) => onChange(e.target.value)}
            />
            <span className="sui-radio__dot" aria-hidden="true" />
            <span className="sui-radio__label">{o.label}</span>
            {o.description && <span className="sui-radio__desc">{o.description}</span>}
          </label>
        );
      })}
    </div>
  );
}
