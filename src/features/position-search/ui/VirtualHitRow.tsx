import type { PositionHit } from "@/entities/search";
import { getBaseName } from "@/shared/lib/path";
import { PositionHitItem } from "@/features/position-search/ui/PositionHitItem";
import type { RowComponentProps } from "react-window";

export type HitRowProps = {
  hits: PositionHit[];
  activeIndex: number;

  currentAbs: string | null;

  relPathOf: (absPath: string) => string;
  resolveAbsPath: (hit: PositionHit) => string | null;

  onActiveIndexChange: (next: number) => void;
  onAccept: (hit: PositionHit) => void;
};

export function VirtualHitRow(props: RowComponentProps<HitRowProps>) {
  const { index, style, hits } = props;

  const hit = hits[index];
  const isActive = index === props.activeIndex;

  const abs = props.resolveAbsPath(hit);
  const rel = abs ? props.relPathOf(abs) : "path unknown";

  const isSame = abs && props.currentAbs ? abs === props.currentAbs : false;

  return (
    <PositionHitItem
      style={style}
      // react-window の `ariaAttributes.role` は `listitem` である。`listbox` の子は `option` なので、`role` は渡さない。
      posInSet={props.ariaAttributes["aria-posinset"]}
      setSize={props.ariaAttributes["aria-setsize"]}
      relPath={rel}
      fileName={getBaseName(rel)}
      isSameFile={isSame}
      tesuu={hit.cursor.tesuu}
      forks={hit.cursor.forkPointers.length}
      isActive={isActive}
      onSelect={() => {
        if (index !== props.activeIndex) props.onActiveIndexChange(index);
      }}
      onAccept={() => props.onAccept(hit)}
    />
  );
}
