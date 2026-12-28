import type { ReactNode } from "react";
import "@/features/settings/ui/kit/SStats.scss";

type Stat = {
  label: string;
  value: ReactNode;
  hint?: string;
};

/** 名前と値の組を並べた一覧。`hint` は、値の下に表示する補足 */
export default function SStats({ items }: { items: Stat[] }) {
  return (
    <dl className="sui-stats">
      {items.map(({ label, value, hint }) => (
        <div key={label} className="sui-stats__item">
          <dt className="sui-stats__label">{label}</dt>
          <dd className="sui-stats__value">{value}</dd>
          {hint && <dd className="sui-stats__hint">{hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
