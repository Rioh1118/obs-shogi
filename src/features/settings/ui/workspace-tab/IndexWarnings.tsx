import { useMemo } from "react";

import { pickWarns, type IndexWarnPayload } from "@/entities/search";
import Button from "@/shared/ui/Button/Button";
import SoftBreakText from "@/shared/ui/SoftBreakText";

const WARN_SLOTS = 5;

type Props = { warns: IndexWarnPayload[]; onClear: () => void };

export function IndexWarnings({ warns, onClear }: Props) {
  const shownWarns = useMemo(() => pickWarns(warns, WARN_SLOTS), [warns]);

  return (
    <div>
      <h4 className="wsTab__warnTitle">読み取り警告 {warns.length.toLocaleString()}件</h4>

      <table className="wsTab__warns">
        <thead>
          <tr>
            <th scope="col">場所</th>
            <th scope="col">内容</th>
          </tr>
        </thead>
        <tbody>
          {shownWarns.map((w) => (
            <tr key={`${w.kind}:${w.path}:${w.message}`}>
              <td className="wsTab__warnPath">
                <SoftBreakText text={w.path} />
              </td>
              <td>{w.message}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {warns.length > shownWarns.length && (
        <p className="wsTab__note">
          {`ほか ${(warns.length - shownWarns.length).toLocaleString()} 件（読めなかった場所を先に、${shownWarns.length} 件だけ表示しています）`}
        </p>
      )}
      <Button className="wsTab__clear" onClick={onClear}>
        警告をクリア
      </Button>
    </div>
  );
}
