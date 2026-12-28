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
  const facts = useMemo(() => kifuOverview(jkf), [jkf]);

  return (
    <dl className="kifu-import__summary" role="status">
      <div className="kifu-import__fact">
        <dt>読み取った形式</dt>
        <dd>{format}</dd>
      </div>
      <div className="kifu-import__fact">
        <dt>手数</dt>
        <dd>{moves}手</dd>
      </div>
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
