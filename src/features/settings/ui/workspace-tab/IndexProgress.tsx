import type { IndexUiState } from "@/entities/search";

function percent(done: number, total: number) {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

export function IndexProgress({ idx }: { idx: IndexUiState }) {
  const total = idx.state === "Updating" ? idx.dirtyCount : idx.totalFiles;
  if (total <= 0) return null;

  const pct = percent(idx.doneFiles, total);

  return (
    <div className="wsTab__progress">
      <div className="wsTab__bar">
        <div className="wsTab__barFill" style={{ width: `${pct}%` }} />
      </div>

      <div className="wsTab__progressMeta">
        <span className="wsTab__progressLeft">
          {idx.doneFiles.toLocaleString()} / {total.toLocaleString()} files
          <span className="wsTab__pct">{pct}%</span>
        </span>

        {idx.currentPath && (
          <span className="wsTab__progressPath" title={idx.currentPath}>
            {idx.currentPath}
          </span>
        )}
      </div>
    </div>
  );
}
