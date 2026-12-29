import { useMemo } from "react";

import { pickWarns, type IndexWarnPayload } from "@/entities/search";
import SoftBreakText from "@/shared/ui/SoftBreakText";

const WARN_SLOTS = 5;

export function IndexWarnings({ warns }: { warns: IndexWarnPayload[] }) {
  const shownWarns = useMemo(() => pickWarns(warns, WARN_SLOTS), [warns]);

  return (
    <div className="wsTab__warns">
      <h4 className="wsTab__warnTitle">読み取り警告</h4>

      {warns.length > shownWarns.length && (
        <p className="wsTab__warnMore">
          {`ほか ${(warns.length - shownWarns.length).toLocaleString()} 件（読めなかった場所を先に、${shownWarns.length} 件だけ表示しています）`}
        </p>
      )}

      <ul className="wsTab__warnList">
        {shownWarns.map((w) => (
          <li key={`${w.kind}:${w.path}:${w.message}`} className="wsTab__warnItem">
            <span className="wsTab__warnMsg">{w.message}</span>
            <span className="wsTab__warnPath">
              <SoftBreakText text={w.path} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
