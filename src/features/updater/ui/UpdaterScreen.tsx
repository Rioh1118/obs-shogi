import { useRef } from "react";
import { createPortal } from "react-dom";
import { useUpdater } from "@/entities/updater";
import type { UpdaterFailure, UpdaterStatus } from "@/entities/updater";
import type { NotifyAction, VisibleTier } from "@/shared/lib/notification/types";
import NoticeBand from "@/shared/ui/notification/NoticeBand";
import { usePublishedHeight } from "@/shared/ui/notification/usePublishedHeight";
import "@/features/updater/ui/UpdaterScreen.scss";

type Band = {
  tier: VisibleTier;
  title: string;
  text: string;
  body?: string;
  actions?: NotifyAction[];
  progress?: number;
  canDismiss: boolean;
};

// macOS では、2つのアプリを1回の操作で交換できないファイルシステムの場合に、旧いアプリを移動してから新しいアプリを配置する。途中で失敗すると、元の場所にアプリがない状態になる場合がある。
function failureBand({ stage, detail }: UpdaterFailure): Band {
  if (stage === "download") {
    const hint = "通信を確認して、もう一度お試しください。アプリはそのまま使えます。";
    return {
      tier: "warning",
      title: "更新を取得できませんでした",
      text: hint,
      body: `${hint}\n${detail}`,
      canDismiss: true,
    };
  }
  const hint =
    "このまま終了すると起動できなくなることがあります。閉じる前に、配布元から最新版を入れ直してください。";
  return {
    tier: "fatal",
    title: "更新を適用できませんでした",
    text: hint,
    body: `${hint}\n${detail}`,
    canDismiss: true,
  };
}

function bandOf(
  status: UpdaterStatus,
  run: {
    update: () => Promise<void>;
    skip: () => Promise<void>;
    exitAndInstall: () => Promise<void>;
    restart: () => Promise<void>;
  },
): Band | null {
  switch (status.phase) {
    case "idle":
    case "checking":
      return null;
    case "available":
      return {
        tier: "info",
        title: "新しいバージョンが利用可能",
        text: `バージョン v${status.version} が公開されています`,
        actions: [
          { label: "今すぐ更新", run: run.update },
          { label: "この版は飛ばす", run: run.skip },
        ],
        canDismiss: true,
      };
    case "downloading":
      return {
        tier: "info",
        title: "ダウンロード中…",
        text: `${status.progress}%`,
        progress: status.progress,
        canDismiss: false,
      };
    // Windows では、更新を適用するとアプリが終了する。
    case "awaitingExit": {
      const lost =
        status.unsavedInputs.length > 0
          ? `${status.unsavedInputs.join("、")}は保存されていません。`
          : "";
      const writing = status.writing
        ? "ファイルへの書き込みが終わっていません。待っても終わらないときは、押すと書き込みの途中で終了します。"
        : "";
      return {
        tier: "warning",
        title: "更新を適用すると、アプリを終了します",
        text: `${writing}${lost}保存してから「終了して適用」を押してください。`,
        actions: [{ label: "終了して適用", run: run.exitAndInstall }],
        canDismiss: false,
      };
    }
    case "installing":
      return {
        tier: "info",
        title: "更新を適用中…",
        text: "アプリを入れ替えています。終わるまで閉じないでください。",
        canDismiss: false,
      };
    case "ready":
      return {
        tier: "info",
        title: "更新の準備ができました",
        text: "次に起動したときから新しいバージョンになります。いま切り替えることもできます。",
        actions: [
          {
            label: "いま再起動",
            run: run.restart,
            failureBody:
              "アプリを終了してから、もう一度起動してください。次に起動したときから新しいバージョンになります。",
          },
        ],
        canDismiss: false,
      };
    case "error":
      return failureBand(status.failure);
  }
}

/** 更新の状態と操作を、画面の上端に表示する。アプリに1つだけ配置する。 */
export default function UpdaterScreen() {
  const { status, downloadAndInstall, exitAndInstall, restart, dismiss, skipCurrentVersion } =
    useUpdater();
  const ref = useRef<HTMLDivElement>(null);

  const band = bandOf(status, {
    update: downloadAndInstall,
    skip: skipCurrentVersion,
    exitAndInstall,
    restart,
  });
  usePublishedHeight(ref, "--update-band-h", band !== null);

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
