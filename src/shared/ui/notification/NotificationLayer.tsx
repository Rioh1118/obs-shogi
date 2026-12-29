import { useRef } from "react";
import { createPortal } from "react-dom";
import Modal from "@/shared/ui/Modal";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import type { Notification } from "@/shared/lib/notification/types";
import Notice from "@/shared/ui/notification/Notice";
import { NoticeBands } from "@/shared/ui/notification/NoticeBands";
import { noticePropsOf } from "@/shared/ui/notification/noticeProps";
import { PassingLine } from "@/shared/ui/notification/PassingLine";
import { usePassingRoom } from "@/shared/ui/notification/usePassingRoom";
import "@/shared/ui/notification/NotificationLayer.scss";

const PASSING_PARTS = { textClass: "notice-line__text", titleClass: "notice-line__title" };

const isLasting = (n: Notification) =>
  n.presentation === "banner" || (n.presentation === "toast" && !n.autoDismiss);

function announcementOf(newest: Notification | undefined): string {
  return newest ? [newest.title, newest.body].filter(Boolean).join("。") : "";
}

/**
 * `useNotifications` の通知を全部表示する。
 *
 * `banner` と、`autoDismiss` が偽の `toast` は、新しい順に通知のバーに表示する。`autoDismiss` が真の `toast` は、
 * タイトルバーの中に1件ずつ表示して、幅が不足する場合は通知のバーに表示する。`modal` は1件ずつ表示する。
 */
export default function NotificationLayer() {
  const { notifications, dismiss } = useNotifications();

  const passingRef = useRef<HTMLDivElement>(null);
  const passing = notifications.find((n) => n.presentation === "toast" && n.autoDismiss);
  const isPassingBanded = usePassingRoom(passingRef, passing?.id, PASSING_PARTS);
  const bandedPassing = isPassingBanded ? passing : undefined;
  const modal = notifications.find((n) => n.presentation === "modal");

  return (
    <>
      {createPortal(
        <div className="notice-layer">
          <p className="notice-layer__announce" aria-live="polite">
            {announcementOf(notifications[notifications.length - 1])}
          </p>
          <NoticeBands
            lasting={notifications.filter(isLasting).reverse()}
            passing={bandedPassing}
            onDismiss={dismiss}
          />
          {passing && !isPassingBanded && (
            <PassingLine
              key={passing.id}
              lineRef={passingRef}
              {...noticePropsOf(passing)}
              onDismiss={() => dismiss(passing.id)}
            />
          )}
        </div>,
        document.getElementById("modal-root") ?? document.body,
      )}

      {modal && (
        <Modal onClose={() => dismiss(modal.id)} label={modal.title} size="sm" scroll="content">
          <Notice
            key={modal.id}
            {...noticePropsOf(modal)}
            className="notice--modal"
            onDismiss={() => dismiss(modal.id)}
          />
        </Modal>
      )}
    </>
  );
}
