import { useId, useState, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import Button from "@/shared/ui/Button/Button";
import type { NotifyAction, VisibleTier } from "@/shared/lib/notification/types";
import { TIER_ICONS, TIER_ROLES } from "@/shared/ui/notification/tiers";
import { useNoticeActions } from "@/shared/ui/notification/useNoticeActions";
import "@/shared/ui/notification/NoticeBand.scss";

type Props = {
  tier: VisibleTier;
  title: string;
  /** 1行で表示する文。指定した場合は、`body` の1行目の代わりに表示する */
  text?: string;
  /** 全文。「詳細」を選択すると、下に表示する */
  body?: string;
  actions?: NotifyAction[];
  count?: number;
  onDismiss?: () => void;
  extra?: ReactNode;
};

const NO_ACTIONS: NotifyAction[] = [];

export default function NoticeBand({
  tier,
  title,
  text,
  body,
  actions = NO_ACTIONS,
  count,
  onDismiss,
  extra,
}: Props) {
  const Icon = TIER_ICONS[tier];
  const bodyId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { running, failed, invoke } = useNoticeActions(actions);

  const line = text ?? body?.split("\n")[0];

  return (
    <div className={`notice-band notice-band--${tier}`} role={TIER_ROLES[tier]}>
      <div className="notice-band__row">
        <Icon className="notice-band__icon" size={16} strokeWidth={2} aria-hidden="true" />

        <p className="notice-band__title" title={title}>
          {title}
        </p>

        <p className="notice-band__text" title={text ?? body}>
          {line}
        </p>

        <div className="notice-band__actions">
          {count !== undefined && <span className="notice-band__count">{count}件</span>}
          {actions.map((action, at) => (
            <Button
              key={at}
              size="sm"
              tone={at === 0 ? "primary" : "neutral"}
              busy={running === action}
              onClick={() => invoke(action)}
            >
              {action.label}
            </Button>
          ))}
          {body && (
            <button
              type="button"
              className="notice-band__action"
              aria-expanded={isOpen}
              aria-controls={bodyId}
              onClick={() => setIsOpen((v) => !v)}
            >
              詳細
              <ChevronDown className="notice-band__chevron" size={12} aria-hidden="true" />
            </button>
          )}
          {extra}
        </div>

        {onDismiss && (
          <button
            type="button"
            className="notice-band__close"
            aria-label={`「${title}」を閉じる`}
            onClick={onDismiss}
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        {failed && (
          <p className="notice-band__failed" role="alert">
            「{failed.label}」を実行できませんでした。
            {failed.failureBody && ` ${failed.failureBody}`}
          </p>
        )}

        {body && isOpen && (
          <p className="notice-band__body" id={bodyId}>
            {body}
          </p>
        )}
      </div>
    </div>
  );
}
