import type { RefObject } from "react";
import { X } from "lucide-react";
import type { VisibleTier } from "@/shared/lib/notification/types";
import { TIER_ICONS, TIER_ROLES } from "@/shared/ui/notification/tiers";

type Props = {
  lineRef: RefObject<HTMLDivElement | null>;
  tier: VisibleTier;
  title: string;
  body?: string;
  count?: number;
  onDismiss: () => void;
};

/** タイトルバーの中に、1行で表示する通知。 */
export function PassingLine({ lineRef, tier, title, body, count, onDismiss }: Props) {
  const Icon = TIER_ICONS[tier];
  return (
    <div
      ref={lineRef}
      className={`notice-line notice-line--${tier}`}
      role={TIER_ROLES[tier]}
      data-tauri-drag-region="deep"
    >
      <Icon className="notice-line__icon" size={14} aria-hidden="true" />
      <p className="notice-line__title" title={title}>
        {title}
      </p>
      {body && (
        <p className="notice-line__text" title={body}>
          {body}
        </p>
      )}
      {count !== undefined && <span className="notice-line__count">{count}件</span>}
      <button
        type="button"
        className="notice-line__close"
        aria-label={`「${title}」を閉じる`}
        onClick={onDismiss}
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
