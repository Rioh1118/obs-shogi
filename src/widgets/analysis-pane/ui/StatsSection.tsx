import "@/widgets/analysis-pane/ui/StatsSection.scss";

type StatsSectionProps = {
  searchStats: {
    depth?: number | null;
    nodes?: number | null;
    time_ms?: number | null;
  } | null;
};

const UNKNOWN = "—";

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

// TODO(#380): Rust の `search.rs` が破棄している `seldepth`、`nps`、`hashfull` を表示する。
function StatsSection({ searchStats }: StatsSectionProps) {
  const depth = searchStats?.depth ?? null;
  const nodes = searchStats?.nodes ?? null;
  const timeMs = searchStats?.time_ms ?? null;

  const nps = nodes !== null && timeMs !== null && timeMs > 0 ? (nodes / timeMs) * 1000 : null;

  const items: { label: string; value: string; detail?: true }[] = [
    { label: "深さ", value: depth !== null ? String(depth) : UNKNOWN },
    { label: "ノード数", value: nodes !== null ? formatCount(nodes) : UNKNOWN, detail: true },
    { label: "NPS", value: nps !== null ? formatCount(Math.round(nps)) : UNKNOWN, detail: true },
  ];

  return (
    <div className="stats-section">
      {items.map((item) => (
        <div
          key={item.label}
          className={`stats-section__item${item.detail ? " stats-section__item--detail" : ""}`}
        >
          <span>{item.label}</span>
          <span>{item.value}</span>
        </div>
      ))}
    </div>
  );
}

export default StatsSection;
