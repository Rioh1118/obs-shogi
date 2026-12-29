import { memo } from "react";
import type { GameInfo } from "@/entities/kifu-headers";
import { GOTE_GLYPH, SENTE_GLYPH } from "@/shared/lib/turn";
import type { SearchHit } from "@/features/file-search/lib/searchCatalog";
import MarkedText from "@/features/file-search/ui/MarkedText";

type Marks = SearchHit["marks"];

function sliceMarks(
  marks: ReadonlySet<number> | undefined,
  start: number,
  end: number,
): ReadonlySet<number> | undefined {
  if (!marks) return undefined;
  const out = new Set<number>();
  for (const m of marks) if (m >= start && m < end) out.add(m - start);
  return out;
}

/** 対局日と対局者 */
function GameTitle({ info, marks }: { info: GameInfo; marks: Marks }) {
  return (
    <>
      {info.date && (
        <span className="file-search__date">
          <MarkedText text={info.date} marks={marks.get("date")} />
        </span>
      )}
      {info.sente && (
        <span>
          {SENTE_GLYPH}
          <MarkedText text={info.sente} marks={marks.get("sente")} />
        </span>
      )}
      {info.gote && (
        <span>
          {GOTE_GLYPH}
          <MarkedText text={info.gote} marks={marks.get("gote")} />
        </span>
      )}
    </>
  );
}

type Props = {
  hit: SearchHit;
  id: string;
  active: boolean;
  onSelect: (path: string) => void;
  onOpen: (path: string) => void;
};

function FileSearchRow({ hit, id, active, onSelect, onOpen }: Props) {
  const { entry, marks } = hit;
  const { info, path, relPath } = entry;
  const pathMarks = marks.get("path");
  const nameStart = relPath.lastIndexOf("/") + 1;
  const folderEnd = Math.max(0, nameStart - 1);
  const hasPlayers = info !== null && (info.sente !== null || info.gote !== null);

  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      className={active ? "file-search__row file-search__row--active" : "file-search__row"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onSelect(path)}
      onDoubleClick={() => onOpen(path)}
    >
      <span className="file-search__title">
        {hasPlayers ? (
          <GameTitle info={info} marks={marks} />
        ) : (
          <MarkedText
            text={relPath.slice(nameStart)}
            marks={sliceMarks(pathMarks, nameStart, relPath.length)}
          />
        )}
      </span>
      <span className="file-search__event">
        {info?.event && <MarkedText text={info.event} marks={marks.get("event")} />}
      </span>
      <span className="file-search__place">
        {hasPlayers ? (
          <MarkedText text={relPath} marks={pathMarks} />
        ) : (
          <MarkedText
            text={relPath.slice(0, folderEnd)}
            marks={sliceMarks(pathMarks, 0, folderEnd)}
          />
        )}
      </span>
    </li>
  );
}

export default memo(FileSearchRow);
