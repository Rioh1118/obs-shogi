import { X } from "lucide-react";
import Button from "@/shared/ui/Button/Button";
import type { NotifyAction, VisibleTier } from "@/shared/lib/notification/types";
import { TIER_ICONS, TIER_ROLES } from "@/shared/ui/notification/tiers";
import { useNoticeActions } from "@/shared/ui/notification/useNoticeActions";
import "@/shared/ui/notification/Notice.scss";

const ICON_SIZE = 16;

export type NoticeProps = {
  tier: VisibleTier;
  title: string;
  body?: string;
  actions?: NotifyAction[];
  count?: number;
  onDismiss?: () => void;
  className?: string;
};

export default function Notice({
  tier,
  title,
  body,
  actions = [],
  count,
  onDismiss,
  className,
}: NoticeProps) {
  const Icon = TIER_ICONS[tier];
  const { running, failed, invoke } = useNoticeActions(actions);

  const classes = ["notice", `notice--${tier}`, className].filter(Boolean).join(" ");

  return (
    <div className={classes} role={TIER_ROLES[tier]}>
      <Icon className="notice__icon" size={ICON_SIZE} strokeWidth={2} aria-hidden="true" />
      <div className="notice__body">
        <div className="notice__head">
          <p className="notice__title">{title}</p>
          {count !== undefined && <span className="notice__count">{count}件</span>}
        </div>
        {body && <p className="notice__text">{body}</p>}
        {failed && (
          <p className="notice__actionError" role="alert">
            「{failed.label}」を実行できませんでした。
            {failed.failureBody && ` ${failed.failureBody}`}
          </p>
        )}
        {actions.length > 0 && (
          <div className="notice__actions">
            {actions.map((action, at) => (
              <Button
                key={at}
                size="sm"
                tone={at === 0 ? "accent" : "neutral"}
                busy={running === action}
                onClick={() => invoke(action)}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
      </div>
      {onDismiss && (
        <button type="button" className="notice__close" aria-label="閉じる" onClick={onDismiss}>
          <X size={ICON_SIZE} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
