import { useRef } from "react";
import { createPortal } from "react-dom";
import { useUpdater } from "@/entities/updater";
import { updateBandOf } from "@/features/updater/lib/updateBand";
import NoticeBand from "@/shared/ui/notification/NoticeBand";
import { useAlignToNoticeAnchor } from "@/shared/ui/notification/noticeAnchor";
import { usePublishedHeight } from "@/shared/ui/notification/usePublishedHeight";
import "@/features/updater/ui/UpdaterScreen.scss";

/** 更新の状態と操作を、画面の下端に重ねて表示する。アプリに1つだけ配置する。 */
export default function UpdaterScreen() {
  const { status, downloadAndInstall, exitAndInstall, restart, dismiss, skipCurrentVersion } =
    useUpdater();
  const ref = useRef<HTMLDivElement>(null);

  const band = updateBandOf(status, {
    update: downloadAndInstall,
    skip: skipCurrentVersion,
    exitAndInstall,
    restart,
  });
  usePublishedHeight(ref, "--update-band-h", band !== null);
  useAlignToNoticeAnchor(ref, band !== null);

  if (!band) return null;

  return createPortal(
    <div className="updater-band" ref={ref}>
      <NoticeBand
        tier={band.tier}
        title={band.title}
        text={band.text}
        body={band.body}
        actions={band.actions}
        onDismiss={band.canDismiss ? dismiss : undefined}
        extra={
          band.progress !== undefined && (
            <span className="updater-band__progress">
              <span className="updater-band__progressFill" style={{ width: `${band.progress}%` }} />
            </span>
          )
        }
      />
    </div>,
    document.body,
  );
}
