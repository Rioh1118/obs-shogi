import { memo, type MouseEvent } from "react";
import type { GameInfo } from "@/entities/kifu-headers";
import { GOTE_GLYPH, SENTE_GLYPH } from "@/shared/lib/turn";
import { sliceMarks } from "@/features/file-search/lib/marks";
import type { SearchHit } from "@/features/file-search/lib/searchCatalog";
import FileSearchDetail from "@/features/file-search/ui/FileSearchDetail";
import MarkedText from "@/features/file-search/ui/MarkedText";

type Marks = SearchHit["marks"];

/** 対局日と対局者 */
function GameTitle({ info, marks }: { info: GameInfo; marks: Marks }) {
  return (
    <>
      {info.date && (
        <span className="file-search__part file-search__date">
          <MarkedText text={info.date} marks={marks.get("date")} />
        </span>
      )}
      {info.sente && (
        <span className="file-search__part">
          {SENTE_GLYPH} <MarkedText text={info.sente} marks={marks.get("sente")} />
        </span>
      )}
      {info.gote && (
        <span className="file-search__part">
          {GOTE_GLYPH} <MarkedText text={info.gote} marks={marks.get("gote")} />
        </span>
      )}
    </>
  );
}

/** 棋譜のフォルダ。一致した文字がファイルの名前にある場合は、ファイルの名前も表示する。 */
function Place({ relPath, marks }: { relPath: string; marks: ReadonlySet<number> | undefined }) {
  const nameStart = relPath.lastIndexOf("/") + 1;
  const isNameMarked = [...(marks ?? [])].some((at) => at >= nameStart);
  const end = isNameMarked ? relPath.length : Math.max(0, nameStart - 1);
  if (end === 0) return <>ワークスペースの直下</>;
  return <MarkedText text={relPath.slice(0, end)} marks={sliceMarks(marks, 0, end)} />;
}

type Props = {
  hit: SearchHit;
  id: string;
  active: boolean;
  onSelect: (path: string) => void;
  /** 選択している棋譜を開く */
  onOpenSelected: () => void;
};

function FileSearchRow({ hit, id, active, onSelect, onOpenSelected }: Props) {
  const { entry, marks } = hit;
  const { info, path, relPath } = entry;
  const pathMarks = marks.get("path");
  const nameStart = relPath.lastIndexOf("/") + 1;
  const hasPlayers = info !== null && (info.sente !== null || info.gote !== null);

  // 1回目のクリックで、前に選択していた行の高さが小さくなって、2回目のクリックが別の行に届く場合がある。
  // そのため、2回目のクリックは、届いた行ではなく、選択している棋譜を開く。
  const handleClick = (e: MouseEvent) => {
    if (e.detail >= 2) onOpenSelected();
    else onSelect(path);
  };

  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      className={active ? "file-search__row file-search__row--active" : "file-search__row"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={handleClick}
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
        <Place
          relPath={relPath}
          marks={hasPlayers ? pathMarks : sliceMarks(pathMarks, 0, nameStart)}
        />
      </span>
      {active && <FileSearchDetail hit={hit} showsFile={hasPlayers} />}
    </li>
  );
}

export default memo(FileSearchRow);
