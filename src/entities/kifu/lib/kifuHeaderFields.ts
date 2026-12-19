import { parseCommaSeparatedTags } from "@/shared/lib/tags";

import type { JKFData } from "@/entities/kifu/model/jkf";
import { isHandicap, playerHeaderKeys } from "@/entities/kifu/lib/playerNames";

/** 棋譜の情報のダイアログの欄。並びは画面の上から */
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

/** 棋譜の情報のダイアログの欄の1つ */
export type KifuHeaderField = (typeof KIFU_HEADER_FIELDS)[number];

/** 欄ごとの値。値の無い欄は空文字 */
export type KifuHeaderValues = Record<KifuHeaderField, string>;

/** 対局者でない欄の、JKF の `header` のキー。省略名は駒落ちでも同じキー（KIF に `下手省略名` は無い） */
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

/**
 * タグを持つ JKF の `header` のキー。タグをカンマ（`,`）でつないだ1つの文字列で持つ。
 * 作成フォームの古い版が書いた形のまま（`docs/spec/features/kifu-metadata.md` の判断 M21）
 */
const TAGS_KEY = "tags";

/**
 * CSA の棋譜に書けない欄。変換クレートが CSA に書かない
 * （`research/kifu-headers/header-round-trip.md` の H2-4）
 */
export const CSA_UNWRITABLE_FIELDS: ReadonlySet<KifuHeaderField> = new Set([
  "senteShort",
  "goteShort",
  "title",
]);

/** 棋譜を開いたときの、ダイアログの欄の中身 */
export type KifuHeaderForm = {
  /** 平手でない手合割か。対局者の欄の名前を「下手」「上手」にする */
  handicap: boolean;
  values: KifuHeaderValues;
  /** ヘッダの `tags` を割ったタグ。前後の空白と空のものを除き、同じものは1つにした、ファイルの順 */
  tags: string[];
  /** ダイアログの欄とタグに無いヘッダの欄。値のあるものだけ、ヘッダの順で */
  otherFields: [string, string][];
};

function keysOf(jkf: JKFData) {
  return { ...FIXED_KEYS, ...playerHeaderKeys(jkf) } satisfies Record<KifuHeaderField, string>;
}

/** 棋譜のヘッダから、ダイアログの欄の値と、欄に無いヘッダの欄を取り出す */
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

/** 保存で書く欄と値。`tags` は渡したときだけ書き、空の並びはヘッダから外す */
export type KifuHeaderChanges = Partial<KifuHeaderValues> & { tags?: readonly string[] };

/**
 * 変えた欄だけを棋譜のヘッダに当てた、新しいヘッダを返す。渡した棋譜は変えない。
 *
 * 値が空の欄はヘッダから外す（変換クレートは、キーが残っていると値の空な行を書く）。
 * 渡していない欄と、ダイアログの欄に無いヘッダの欄は、名前も値も変えない。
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
    // 空白を挟まずにつなぐ。開いたときは空白を除いて読むので、どちらで書いても同じに読める
    if (tags.length === 0) delete header[TAGS_KEY];
    else header[TAGS_KEY] = tags.join(",");
  }
  return header;
}
