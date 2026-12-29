import { AlertTriangle } from "lucide-react";

import { useFileTree } from "@/entities/file-tree";
import { indexHealth, usePositionSearch } from "@/entities/search";
import { indexStatusWords } from "@/features/settings/lib/indexStatusWords";
import { SSection, SStats } from "@/features/settings/ui/kit";
import { IndexProgress } from "@/features/settings/ui/workspace-tab/IndexProgress";
import { IndexWarnings } from "@/features/settings/ui/workspace-tab/IndexWarnings";
import Button from "@/shared/ui/Button/Button";

export default function IndexStatusSection() {
  const { state: search, clearWarns } = usePositionSearch();
  const { watchStatus } = useFileTree();

  const idx = search.index;
  const warns = search.warns;

  const health = indexHealth(idx);
  const words = indexStatusWords(idx.state, health, watchStatus === "lost");

  return (
    <SSection
      title="状態"
      description="局面検索インデックスの準備状況を表示します。"
      actions={
        warns.length > 0 && (
          <Button size="sm" onClick={clearWarns}>
            警告をクリア
          </Button>
        )
      }
    >
      {words.map((word) => (
        <p key={word.label} className={`wsTab__word wsTab__word--${word.tone}`}>
          {word.tone === "warn" && <AlertTriangle size={14} aria-hidden="true" />}
          {word.tone === "work" && <span className="wsTab__spin" aria-hidden="true" />}
          {word.label}
        </p>
      ))}

      <SStats
        items={[
          { label: "対象ファイル", value: idx.totalFiles.toLocaleString() },
          {
            label: "未同期",
            value: idx.scanFailed ? "確認できていません" : idx.dirtyCount.toLocaleString(),
          },
          {
            label: "索引済み",
            value: `${idx.indexedFiles.toLocaleString()} / ${idx.totalFiles.toLocaleString()}`,
          },
          { label: "警告", value: warns.length.toLocaleString() },
        ]}
      />

      {health === "building" && <IndexProgress idx={idx} />}
      {warns.length > 0 && <IndexWarnings warns={warns} />}
    </SSection>
  );
}
