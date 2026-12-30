import { useRef } from "react";
import { createPortal } from "react-dom";
import Modal from "@/shared/ui/Modal";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import type { Notification } from "@/shared/lib/notification/types";
import Notice from "@/shared/ui/notification/Notice";
import { NoticeBands } from "@/shared/ui/notification/NoticeBands";
import { noticePropsOf } from "@/shared/ui/notification/noticeProps";
import { useAlignToNoticeAnchor } from "@/shared/ui/notification/noticeAnchor";
import { PassingToast } from "@/shared/ui/notification/PassingToast";
import "@/shared/ui/notification/NotificationLayer.scss";

const isLasting = (n: Notification) =>
  n.presentation === "banner" || (n.presentation === "toast" && !n.autoDismiss);

function announcementOf(newest: Notification | undefined): string {
  return newest ? [newest.title, newest.body].filter(Boolean).join("。") : "";
}

/**
 * `useNotifications` の通知を全部表示する。
 *
 * `banner` と、`autoDismiss` が偽の `toast` は、画面の下端の通知のバーに、新しい順に表示する。`autoDismiss` が真の
 * `toast` は、その上に1件ずつ重ねて表示する。`modal` は1件ずつ表示する。
 */
export default function NotificationLayer() {
  const { notifications, dismiss, holdAutoDismiss } = useNotifications();

  const passingRef = useRef<HTMLDivElement>(null);
  const passing = notifications.find((n) => n.presentation === "toast" && n.autoDismiss);
  useAlignToNoticeAnchor(passingRef, passing !== undefined);
  const modal = notifications.find((n) => n.presentation === "modal");

  return (
    <>
      {createPortal(
        <div className="notice-layer">
          <p className="notice-layer__announce" aria-live="polite">
            {announcementOf(notifications[notifications.length - 1])}
          </p>
          <NoticeBands lasting={notifications.filter(isLasting).reverse()} onDismiss={dismiss} />
          {passing && (
            <div className="notice-layer__passing" ref={passingRef}>
              <PassingToast
                key={passing.id}
                {...noticePropsOf(passing)}
                onDismiss={() => dismiss(passing.id)}
                onHold={holdAutoDismiss}
              />
            </div>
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
