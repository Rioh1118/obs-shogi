import type { UpdaterFailure, UpdaterStatus } from "@/entities/updater";
import type { NotifyAction, VisibleTier } from "@/shared/lib/notification/types";

/** 更新の通知のバーに表示する内容。 */
export type UpdateBand = {
  tier: VisibleTier;
  title: string;
  text: string;
  body?: string;
  actions?: NotifyAction[];
  progress?: number;
  canDismiss: boolean;
};

type UpdateRuns = {
  update: () => Promise<void>;
  skip: () => Promise<void>;
  exitAndInstall: () => Promise<void>;
  restart: () => Promise<void>;
};

// macOS では、2つのアプリを1回の操作で交換できないファイルシステムの場合に、旧いアプリを移動してから新しいアプリを配置する。途中で失敗すると、元の場所にアプリがない状態になる場合がある。
function failureBand({ stage, detail }: UpdaterFailure): UpdateBand {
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

/** 更新の状態から、表示する内容を返す。表示しない状態の場合は `null` を返す。 */
export function updateBandOf(status: UpdaterStatus, run: UpdateRuns): UpdateBand | null {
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
