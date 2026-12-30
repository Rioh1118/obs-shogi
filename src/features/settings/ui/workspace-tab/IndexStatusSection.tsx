import { AlertTriangle } from "lucide-react";

import { useFileTree } from "@/entities/file-tree";
import { indexHealth, usePositionSearch } from "@/entities/search";
import { indexSummary } from "@/features/settings/lib/indexSummary";
import { indexStatusWords } from "@/features/settings/lib/indexStatusWords";
import { SSection } from "@/features/settings/ui/kit";
import { IndexProgress } from "@/features/settings/ui/workspace-tab/IndexProgress";
import { IndexWarnings } from "@/features/settings/ui/workspace-tab/IndexWarnings";

export default function IndexStatusSection() {
  const { state: search, clearWarns } = usePositionSearch();
  const { watchStatus } = useFileTree();

  const idx = search.index;
  const warns = search.warns;

  const health = indexHealth(idx);
  const words = indexStatusWords(idx.state, health, watchStatus === "lost");

  return (
    <SSection
      title="局面検索の索引"
      badge={words.map((word) => (
        <span key={word.label} className={`wsTab__word wsTab__word--${word.tone}`}>
          {word.tone === "warn" && <AlertTriangle size={14} aria-hidden="true" />}
          {word.tone === "work" && <span className="wsTab__spin" aria-hidden="true" />}
          {word.label}
        </span>
      ))}
    >
      <p className="wsTab__summary">{indexSummary(idx)}</p>
      {health === "building" && <IndexProgress idx={idx} />}
      {warns.length > 0 && <IndexWarnings warns={warns} onClear={clearWarns} />}
    </SSection>
  );
}
