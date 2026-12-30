import { useEffect, useState } from "react";
import { RefreshCcw } from "lucide-react";

import { SSection } from "@/features/settings/ui/kit";
import Button from "@/shared/ui/Button/Button";

import { acceptsManualCheck, useUpdater } from "@/entities/updater";
import type { ManualCheckResult } from "@/entities/updater";
import "@/features/settings/ui/update-tab/AppUpdateSection.scss";
import { getAppVersion } from "@/shared/api/app/appVersion";

function manualCheckText(result: ManualCheckResult): string {
  switch (result.kind) {
    case "upToDate":
      return "最新版を使っています。";
    case "found":
      return `新しいバージョン v${result.version} が公開されています。更新の通知から更新できます。`;
    case "foundButSkipped":
      return `新しいバージョン v${result.version} がありますが、この版は飛ばす設定になっています。`;
    case "failed":
      return "更新を確認できませんでした。通信を確認して、もう一度お試しください。";
  }
}

function lastCheckedText(ms: number | null): string {
  if (ms === null) return "まだ確認できていません";
  return new Date(ms).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AppUpdateSection() {
  const { status, persisted, manualCheck, isChecking, checkNow, unskip } = useUpdater();

  const [appVersion, setAppVersion] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getAppVersion()
      .then((v) => {
        if (alive) setAppVersion(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="updateTab">
      <SSection title={appVersion === null ? "ObsShogi" : `ObsShogi ${appVersion}`}>
        {manualCheck && (
          <p className="updateTab__text" role="status">
            {manualCheckText(manualCheck)}
          </p>
        )}
        <div className="updateTab__row">
          <Button
            onClick={() => void checkNow()}
            disabled={isChecking || !acceptsManualCheck(status)}
          >
            <RefreshCcw size={14} aria-hidden="true" />
            更新を確認
          </Button>
          <span className="updateTab__note">
            最後に確認できた時刻: {lastCheckedText(persisted?.lastCheckedMs ?? null)}
          </span>
        </div>
        <p className="updateTab__note">起動のたびに、1回だけ自動で確認します。</p>

        {persisted?.skippedVersion && (
          <div className="updateTab__row">
            <span>v{persisted.skippedVersion} を飛ばす設定になっています</span>
            <Button size="sm" onClick={() => void unskip()}>
              解除
            </Button>
          </div>
        )}
      </SSection>
    </div>
  );
}
