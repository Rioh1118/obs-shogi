import { memo } from "react";
import { GOTE_GLYPH, SENTE_GLYPH } from "@/shared/lib/turn";
import type { SearchHit } from "@/features/file-search/lib/searchCatalog";
import MarkedText from "@/features/file-search/ui/MarkedText";

type Props = {
  hit: SearchHit;
  id: string;
  index: number;
  active: boolean;
  /** 行の番号を受ける。行ごとに関数を作ると `memo` が毎回外れる */
  onSelect: (index: number) => void;
  onOpen: (index: number) => void;
};

/** `marks` のうち `[start, end)` にあるものを、`start` を 0 とする位置へ移す */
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

/**
 * 結果の1行。2行で、1行目は題（対局日・先手・後手）と棋戦、2行目は場所。
 *
 * ヘッダを読めていない棋譜は、題の代わりにファイル名を1行目に出し、2行目はフォルダにする。
 * 題を組めないのに空けておくと、何の行か分からない。
 */
function FileSearchRow({ hit, id, index, active, onSelect, onOpen }: Props) {
  const { entry, marks } = hit;
  const info = entry.info;
  const pathMarks = marks.get("path");
  const slash = entry.relPath.lastIndexOf("/");
  const folder = slash >= 0 ? entry.relPath.slice(0, slash) : "";
  const name = entry.relPath.slice(slash + 1);
  const hasTitle = info !== null && (info.sente !== null || info.gote !== null);

  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      className={active ? "file-search__row file-search__row--active" : "file-search__row"}
      // 押しても入力欄からフォーカスを動かさない。動くと、続けて打った字が欄に入らない
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onSelect(index)}
      onDoubleClick={() => onOpen(index)}
    >
      <span className="file-search__title">
        {hasTitle ? (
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
        ) : (
          <MarkedText text={name} marks={sliceMarks(pathMarks, slash + 1, entry.relPath.length)} />
        )}
      </span>
      <span className="file-search__event">
        {info?.event && <MarkedText text={info.event} marks={marks.get("event")} />}
      </span>
      <span className="file-search__place">
        {hasTitle ? (
          <MarkedText text={entry.relPath} marks={pathMarks} />
        ) : (
          <MarkedText text={folder} marks={sliceMarks(pathMarks, 0, Math.max(slash, 0))} />
        )}
      </span>
    </li>
  );
}

export default memo(FileSearchRow);
