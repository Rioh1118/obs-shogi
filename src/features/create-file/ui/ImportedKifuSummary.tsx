import { useMemo } from "react";
import { kifuOverview } from "@/entities/kifu/lib/kifuOverview";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import "@/features/create-file/ui/ImportedKifuSummary.scss";

type ImportedKifuSummaryProps = {
  format: KifuFormat;
  moves: number;
  jkf: JKFData;
};

function ImportedKifuSummary({ format, moves, jkf }: ImportedKifuSummaryProps) {
  const facts = useMemo(
    () => [{ label: "手数", value: `${moves}手（${format.toUpperCase()}）` }, ...kifuOverview(jkf)],
    [format, moves, jkf],
  );

  return (
    <dl className="kifu-import__summary">
      {facts.map((fact) => (
        <div className="kifu-import__fact" key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default ImportedKifuSummary;
