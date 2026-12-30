import { Fragment } from "react";
import { sliceMarks } from "@/features/file-search/lib/marks";
import type { SearchHit } from "@/features/file-search/lib/searchCatalog";
import MarkedText from "@/features/file-search/ui/MarkedText";

type Value = { text: string; marks: ReadonlySet<number> | undefined };

type Props = {
  hit: SearchHit;
  /** ファイルの名前を表示するかどうか。行の1行目がファイルの名前である場合は `false` */
  showsFile: boolean;
};

/** 選択している行の中に表示する、棋譜の情報。値がない項目は表示しない。 */
export default function FileSearchDetail({ hit, showsFile }: Props) {
  const { entry, marks } = hit;
  const { info, relPath } = entry;
  const nameStart = relPath.lastIndexOf("/") + 1;

  const items: { label: string; values: Value[] }[] = [
    {
      label: "戦型",
      values: (info?.openings ?? []).map((text, i) => ({ text, marks: marks.get(`opening:${i}`) })),
    },
    {
      label: "持ち時間",
      values: info?.timeLimit ? [{ text: info.timeLimit, marks: undefined }] : [],
    },
    {
      label: "タグ",
      values: (info?.tags ?? []).map((text, i) => ({ text, marks: marks.get(`tag:${i}`) })),
    },
    {
      label: "ファイル",
      values: showsFile
        ? [
            {
              text: relPath.slice(nameStart),
              marks: sliceMarks(marks.get("path"), nameStart, relPath.length),
            },
          ]
        : [],
    },
  ].filter(({ values }) => values.length > 0);

  if (items.length === 0) return null;

  return (
    <dl className="file-search__detail">
      {items.map(({ label, values }) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>
            {values.map(({ text, marks: valueMarks }, i) => (
              <Fragment key={i}>
                {i > 0 && "、"}
                <MarkedText text={text} marks={valueMarks} />
              </Fragment>
            ))}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
