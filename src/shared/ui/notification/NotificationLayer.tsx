import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import Modal from "@/shared/ui/Modal";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import type { Notification } from "@/shared/lib/notification/types";
import Notice from "@/shared/ui/notification/Notice";
import NoticeBand from "@/shared/ui/notification/NoticeBand";
import { TIER_ICONS, TIER_ROLES } from "@/shared/ui/notification/tiers";
import { usePassingRoom } from "@/shared/ui/notification/usePassingRoom";
import { usePublishedHeight } from "@/shared/ui/notification/usePublishedHeight";
import "@/shared/ui/notification/NotificationLayer.scss";

const SHOWN_BANDS = 2;

const PASSING_PARTS = { textClass: "notice-line__text", titleClass: "notice-line__title" };

const isLasting = (n: Notification) =>
  n.presentation === "banner" || (n.presentation === "toast" && !n.autoDismiss);

function toNoticeProps(n: Notification) {
  return {
    tier: n.tier,
    title: n.title,
    body: n.body,
    actions: n.actions,
    count: n.dedupeKey === undefined ? undefined : n.count,
  };
}

/**
 * `useNotifications` の通知を全部表示する。
 *
 * `banner` と、`autoDismiss` が偽の `toast` は、新しい順に通知のバーに表示する。`autoDismiss` が真の `toast` は、
 * タイトルバーの中に1件ずつ表示して、幅が不足する場合は通知のバーに表示する。`modal` は1件ずつ表示する。
 */
export default function NotificationLayer() {
  const { notifications, dismiss } = useNotifications();

  const bandsRef = useRef<HTMLDivElement | null>(null);
  const passingRef = useRef<HTMLDivElement | null>(null);
  const [isAllShown, setIsAllShown] = useState(false);

  const newestFirst = (list: Notification[]) => [...list].reverse();

  const bands = newestFirst(notifications.filter(isLasting));
  const shownBands = isAllShown ? bands : bands.slice(0, SHOWN_BANDS);
  const hiddenCount = bands.length - SHOWN_BANDS;
  const passing = notifications.find((n) => n.presentation === "toast" && n.autoDismiss);
  const PassingIcon = passing && TIER_ICONS[passing.tier];
  const isPassingBanded = usePassingRoom(passingRef, passing?.id, PASSING_PARTS);
  const hasBands = bands.length > 0 || isPassingBanded;
  const modal = notifications.find((n) => n.presentation === "modal");

  usePublishedHeight(bandsRef, "--notice-bands-h", hasBands);

  const newest = notifications[notifications.length - 1];
  const announcement = newest ? [newest.title, newest.body].filter(Boolean).join("。") : "";

  const root = document.getElementById("modal-root") ?? document.body;

  return (
    <>
      {createPortal(
        <div className="notice-layer">
          <p className="notice-layer__announce" aria-live="polite">
            {announcement}
          </p>
          {hasBands && (
            <div className="notice-layer__bands" ref={bandsRef}>
              {passing && isPassingBanded && (
                <NoticeBand
                  key={passing.id}
                  tier={passing.tier}
                  title={passing.title}
                  text={passing.body}
                  count={toNoticeProps(passing).count}
                  onDismiss={() => dismiss(passing.id)}
                />
              )}
              {shownBands.map((n, at) => (
                <NoticeBand
                  key={n.id}
                  {...toNoticeProps(n)}
                  onDismiss={() => dismiss(n.id)}
                  extra={
                    hiddenCount > 0 &&
                    at === SHOWN_BANDS - 1 && (
                      <button
                        type="button"
                        className="notice-band__action"
                        aria-expanded={isAllShown}
                        onClick={() => setIsAllShown((v) => !v)}
                      >
                        {isAllShown ? "ほかを隠す" : `ほか ${hiddenCount} 件`}
                      </button>
                    )
                  }
                />
              ))}
            </div>
          )}
          {passing && PassingIcon && !isPassingBanded && (
            <div
              key={passing.id}
              ref={passingRef}
              className={`notice-line notice-line--${passing.tier}`}
              role={TIER_ROLES[passing.tier]}
              data-tauri-drag-region="deep"
            >
              <PassingIcon className="notice-line__icon" size={14} aria-hidden="true" />
              <p className="notice-line__title" title={passing.title}>
                {passing.title}
              </p>
              {passing.body && (
                <p className="notice-line__text" title={passing.body}>
                  {passing.body}
                </p>
              )}
              {passing.dedupeKey !== undefined && (
                <span className="notice-line__count">{passing.count}件</span>
              )}
              <button
                type="button"
                className="notice-line__close"
                aria-label={`「${passing.title}」を閉じる`}
                onClick={() => dismiss(passing.id)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>,
        root,
      )}

      {modal && (
        <Modal onClose={() => dismiss(modal.id)} label={modal.title} size="sm" scroll="content">
          <Notice
            key={modal.id}
            {...toNoticeProps(modal)}
            className="notice--modal"
            onDismiss={() => dismiss(modal.id)}
          />
        </Modal>
      )}
    </>
  );
}
