import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import "@/features/settings/ui/kit/SettingsBadge.scss";

type SettingsBadgeTone = "muted" | "danger" | "warn" | "accent";

type Props = {
  children: ReactNode;
  tone?: SettingsBadgeTone;
};

function SettingsBadge({ children, tone = "muted" }: Props) {
  return (
    <span className={`sbadge sbadge--${tone}`}>
      {(tone === "warn" || tone === "danger") && <AlertTriangle size={12} aria-hidden="true" />}
      {children}
    </span>
  );
}

export default SettingsBadge;
