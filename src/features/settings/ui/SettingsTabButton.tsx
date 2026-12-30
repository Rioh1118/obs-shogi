import { AlertTriangle, type LucideIcon } from "lucide-react";
import "@/features/settings/ui/SettingsTabButton.scss";

import { cx } from "@/features/settings/lib/cx";

type Props = {
  active: boolean;
  label: string;
  icon: LucideIcon;
  needsSetup: boolean;
  onClick: () => void;
};

function SettingsTabButton({ active, label, icon: Icon, needsSetup, onClick }: Props) {
  return (
    <button
      type="button"
      className={cx("stab", active && "stab--active")}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      data-initial-focus={active || undefined}
    >
      <Icon size={16} aria-hidden="true" />
      <span className="stab__label">{label}</span>
      {needsSetup && (
        <span className="stab__needs" title="設定が要ります">
          <AlertTriangle size={13} role="img" aria-label="設定が要ります" />
        </span>
      )}
    </button>
  );
}

export default SettingsTabButton;
