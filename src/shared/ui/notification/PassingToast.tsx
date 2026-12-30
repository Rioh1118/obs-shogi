import { useEffect } from "react";
import { X } from "lucide-react";
import type { VisibleTier } from "@/shared/lib/notification/types";
import { TIER_ICONS, TIER_ROLES } from "@/shared/ui/notification/tiers";

type Props = {
  tier: VisibleTier;
  title: string;
  body?: string;
  count?: number;
  onDismiss: () => void;
  /** ポインタが上にある間は true。自動で閉じる時間を数えない */
  onHold: (isHeld: boolean) => void;
};

/** 自動で閉じる通知。画面の下端の近くに、重ねて表示する。 */
export function PassingToast({ tier, title, body, count, onDismiss, onHold }: Props) {
  const Icon = TIER_ICONS[tier];
  useEffect(() => () => onHold(false), [onHold]);

  return (
    <div
      className="notice-toast"
      role={TIER_ROLES[tier]}
      onPointerEnter={() => onHold(true)}
      onPointerLeave={() => onHold(false)}
    >
      {tier !== "info" && <Icon className="notice-toast__icon" size={16} aria-hidden="true" />}
      <p className="notice-toast__title">{title}</p>
      {body && <p className="notice-toast__text">{body}</p>}
      {count !== undefined && <span className="notice-toast__count">{count}件</span>}
      <button
        type="button"
        className="notice-toast__close"
        aria-label={`「${title}」を閉じる`}
        onClick={onDismiss}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
