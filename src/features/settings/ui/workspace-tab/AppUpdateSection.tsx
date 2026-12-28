import { useEffect, useState } from "react";

import { SSection, SStats } from "@/features/settings/ui/kit";
import Button from "@/shared/ui/Button/Button";

import { acceptsManualCheck, useUpdater } from "@/entities/updater";
import type { ManualCheckResult } from "@/entities/updater";
import { getAppVersion } from "@/shared/api/app/appVersion";

function manualCheckText(result: ManualCheckResult): string {
  switch (result.kind) {
    case "upToDate":
      return "最新版を使っています";
    case "found":
      return `新しいバージョン v${result.version} が公開されています。上の帯から更新できます。`;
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
    <SSection
      title="更新"
      description="アプリ本体の更新を確認します。起動のたびに一度だけ自動で確認します。"
      actions={
        <Button
          size="sm"
          onClick={() => void checkNow()}
          disabled={isChecking || !acceptsManualCheck(status)}
        >
          更新を確認
        </Button>
      }
    >
      <SStats
        items={[
          { label: "現在のバージョン", value: appVersion ?? "—" },
          {
            label: "最後に確認できた",
            value: lastCheckedText(persisted?.lastCheckedMs ?? null),
          },
        ]}
      />

      {manualCheck && (
        <p className="wsTab__updateResult" role="status">
          {manualCheckText(manualCheck)}
        </p>
      )}

      {persisted?.skippedVersion && (
        <div className="wsTab__updateSkipped">
          <span>v{persisted.skippedVersion} を飛ばす設定になっています</span>
          <Button size="sm" onClick={() => void unskip()}>
            解除
          </Button>
        </div>
      )}
    </SSection>
  );
}
