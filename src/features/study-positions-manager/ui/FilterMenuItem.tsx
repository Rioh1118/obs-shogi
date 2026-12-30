import type { ReactNode } from "react";
import "@/features/study-positions-manager/ui/FilterMenu.scss";

export type FilterMenuItemRole = "menuitemradio" | "menuitemcheckbox";

type Props = {
  role: FilterMenuItemRole;
  isOn: boolean;
  onSelect: () => void;
  icon?: ReactNode;
  count?: number;
  children: ReactNode;
};

export function FilterMenuItem({ role, isOn, onSelect, icon, count, children }: Props) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={isOn}
      tabIndex={-1}
      className={`filter-menu__item ${isOn ? "filter-menu__item--on" : ""}`}
      onClick={onSelect}
    >
      {icon}
      <span className="filter-menu__itemText">{children}</span>
      {count !== undefined && <span className="filter-menu__count">{count}</span>}
    </button>
  );
}
