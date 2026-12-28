import { parseCommaSeparatedTags } from "@/shared/lib/tags";

import type { JKFData } from "@/entities/kifu/model/jkf";
import { isHandicap, playerHeaderKeys } from "@/entities/kifu/lib/playerNames";

/** 棋譜の情報のダイアログの入力欄。並び順は画面の表示の順序である */
export const KIFU_HEADER_FIELDS = [
  "sente",
  "senteShort",
  "gote",
  "goteShort",
  "event",
  "title",
  "opening",
  "startTime",
  "endTime",
  "timeLimit",
  "place",
] as const;

export type KifuHeaderField = (typeof KIFU_HEADER_FIELDS)[number];

/** 入力欄ごとの値。値がない項目は空の文字列である */
export type KifuHeaderValues = Record<KifuHeaderField, string>;

const FIXED_KEYS = {
  senteShort: "先手省略名",
  goteShort: "後手省略名",
  event: "棋戦",
  title: "表題",
  opening: "戦型",
  startTime: "開始日時",
  endTime: "終了日時",
  timeLimit: "持ち時間",
  place: "場所",
} as const satisfies Record<Exclude<KifuHeaderField, "sente" | "gote">, string>;

const TAGS_KEY = "tags";

/**
 * CSA の棋譜に項目として残らない入力欄。oxshogi は、値を破棄するか、別の項目の行に書き込む
 */
export const CSA_UNWRITABLE_FIELDS: ReadonlySet<KifuHeaderField> = new Set([
  "senteShort",
  "goteShort",
  "title",
]);

/**
 * 棋譜の情報のダイアログに表示する値。
 *
 * - `handicap`: 駒落ちの場合は真
 * - `tags`: 前後の空白、空の値、重複を除いたタグ
 * - `otherFields`: 入力欄がない項目のキーと値。値が空の項目は含まない
 */
export type KifuHeaderForm = {
  handicap: boolean;
  values: KifuHeaderValues;
  tags: string[];
  otherFields: [string, string][];
};

function keysOf(jkf: JKFData) {
  return { ...FIXED_KEYS, ...playerHeaderKeys(jkf) } satisfies Record<KifuHeaderField, string>;
}

/** 棋譜の情報のダイアログに表示する値を、`jkf` の `header` から取得する */
export function readKifuHeaderFields(jkf: JKFData): KifuHeaderForm {
  const header = jkf.header ?? {};
  const handicap = isHandicap(jkf);
  const keys = keysOf(jkf);
  const shown = new Set<string>([...Object.values(keys), TAGS_KEY]);

  const values = Object.fromEntries(
    KIFU_HEADER_FIELDS.map((field) => [field, header[keys[field]] ?? ""]),
  ) as KifuHeaderValues;
  const otherFields = Object.entries(header).filter(
    ([key, value]) => !shown.has(key) && value.trim().length > 0,
  );
  const tags = parseCommaSeparatedTags(header[TAGS_KEY] ?? "");
  return { handicap, values, tags, otherFields };
}

/** 棋譜の情報の変更。変更しない項目は含まない。空の文字列と、空の `tags` は、項目の削除を表す */
export type KifuHeaderChanges = Partial<KifuHeaderValues> & { tags?: readonly string[] };

/**
 * 変更した項目だけを適用した、新しい `header` を返す。`jkf` は変更しない。
 *
 * 値が空の項目は、キーを削除する。キーがあると、JKF のファイルに、値が空のプロパティが残る。
 */
export function applyKifuHeaderChanges(
  jkf: JKFData,
  changes: KifuHeaderChanges,
): Record<string, string> {
  const { tags, ...fields } = changes;
  const header = { ...jkf.header };
  const keys = keysOf(jkf);
  for (const [field, value] of Object.entries(fields) as [KifuHeaderField, string][]) {
    if (value === "") delete header[keys[field]];
    else header[keys[field]] = value;
  }
  if (tags !== undefined) {
    if (tags.length === 0) delete header[TAGS_KEY];
    else header[TAGS_KEY] = tags.join(",");
  }
  return header;
}
