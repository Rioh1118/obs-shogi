import type { CatalogEntry } from "@/features/file-search/lib/searchCatalog";

const NO_VALUE = "—";

const joined = (values: readonly string[] | undefined) => values?.join(" / ") || NO_VALUE;

/** 選択している棋譜の情報 */
export default function FileSearchDetail({ entry }: { entry: CatalogEntry }) {
  const { info, relPath } = entry;

  return (
    <dl className="file-search__detail">
      <dt>棋戦</dt>
      <dd>{info?.event ?? NO_VALUE}</dd>
      <dt>戦型</dt>
      <dd>{joined(info?.openings)}</dd>
      <dt>持ち時間</dt>
      <dd>{info?.timeLimit ?? NO_VALUE}</dd>
      <dt>タグ</dt>
      <dd>{joined(info?.tags)}</dd>
      <dt>ファイル</dt>
      <dd>{relPath}</dd>
    </dl>
  );
}
