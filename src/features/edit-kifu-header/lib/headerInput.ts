import {
  KIFU_HEADER_FIELDS,
  type KifuHeaderField,
  type KifuHeaderValues,
} from "@/entities/kifu/lib/kifuHeaderFields";

export const DATE_TIME_REFUSAL = "2024/08/31 か 2024/08/31 10:00 の形で入力してください";
export const CSA_TIME_LIMIT_REFUSAL = "CSA の棋譜では、06:00+60 の形で入力してください";

const DATE_TIME_FIELDS: ReadonlySet<KifuHeaderField> = new Set(["startTime", "endTime"]);

/** 年/月/日 と、続く 時:分 か 時:分:秒。日付の区切りは `/` か `-` のどちらかに揃える */
const DATE_TIME = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 日時の欄に打った値を、ファイルに書く形（`YYYY/MM/DD` か `YYYY/MM/DD HH:MM:SS`）にする。
 * 受けない形と、実在しない日付・時刻なら `null`。
 *
 * 書く形は CSA の `$START_TIME` の形で、棋譜検索の対局日（`gameInfoOf`）が頭の `YYYY/MM/DD` を読む。
 */
export function dateTimeToWrite(input: string): string | null {
  const m = DATE_TIME.exec(input.trim());
  if (!m) return null;
  const [, y, , mo, d, h, mi, s] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;

  const ymd = `${y}/${pad(month)}/${pad(day)}`;
  if (h === undefined) return ymd;

  const [hour, minute, second] = [Number(h), Number(mi), Number(s ?? 0)];
  if (hour > 23 || minute > 59 || second > 59) return null;
  return `${ymd} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

/**
 * CSA の `$TIME_LIMIT` の形（時:分+秒読みの秒）か。時は1桁以上、分は2桁、秒は1桁以上。
 * 変換クレートはこの形の持ち時間だけを CSA に書く（`research/kifu-headers/header-round-trip.md` の H2-3）
 */
export function isCsaTimeLimit(input: string): boolean {
  return /^\d+:\d{2}\+\d+$/.test(input);
}

/** 「変えたか」を比べるための値。前後の空白を除き、日時は受ける形なら書く形にそろえる */
function comparable(field: KifuHeaderField, value: string): string {
  const trimmed = value.trim();
  if (!DATE_TIME_FIELDS.has(field)) return trimmed;
  return dateTimeToWrite(trimmed) ?? trimmed;
}

/** 開いたときの値から、どれかの欄を変えたか */
export function hasHeaderChanges(opened: KifuHeaderValues, current: KifuHeaderValues): boolean {
  return KIFU_HEADER_FIELDS.some(
    (field) => comparable(field, opened[field]) !== comparable(field, current[field]),
  );
}

export type HeaderInputCheck = {
  /** 書く欄と書く値。空の値は、その欄をファイルから外す */
  changes: Partial<KifuHeaderValues>;
  /** 断った欄と断りの文。並びは画面の上から */
  refusals: [KifuHeaderField, string][];
};

/**
 * 保存を押したときに、変えた欄を書く値にし、受けない値を断る。
 *
 * 変えていない欄は見ない。決まった形でない日時も、触らなければそのまま残る。
 * 空にした欄は断らない。
 */
export function checkHeaderInput(
  opened: KifuHeaderValues,
  current: KifuHeaderValues,
  savesAsCsa: boolean,
): HeaderInputCheck {
  const changes: Partial<KifuHeaderValues> = {};
  const refusals: [KifuHeaderField, string][] = [];

  for (const field of KIFU_HEADER_FIELDS) {
    if (comparable(field, opened[field]) === comparable(field, current[field])) continue;

    const value = current[field].trim();
    if (value === "") {
      changes[field] = "";
    } else if (DATE_TIME_FIELDS.has(field)) {
      const written = dateTimeToWrite(value);
      if (written === null) refusals.push([field, DATE_TIME_REFUSAL]);
      else changes[field] = written;
    } else if (field === "timeLimit" && savesAsCsa && !isCsaTimeLimit(value)) {
      refusals.push([field, CSA_TIME_LIMIT_REFUSAL]);
    } else {
      changes[field] = value;
    }
  }
  return { changes, refusals };
}
