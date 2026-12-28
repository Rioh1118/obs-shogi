import {
  KIFU_HEADER_FIELDS,
  type KifuHeaderField,
  type KifuHeaderValues,
} from "@/entities/kifu/lib/kifuHeaderFields";

export const DATE_TIME_REFUSAL = "2024/08/31 か 2024/08/31 10:00 の形で入力してください";
export const CSA_TIME_LIMIT_REFUSAL = "CSA の棋譜では、06:00+60 の形で入力してください";

const DATE_TIME_FIELDS: ReadonlySet<KifuHeaderField> = new Set(["startTime", "endTime"]);

const DATE_TIME = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 日時の入力を、棋譜のファイルに書き込む表記に変換する。日時として読み取れない場合は `null` を返す。
 *
 * CSA の `$START_TIME` と `$END_TIME` は、月、日、時、分、秒を2桁で記載する形式である。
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

/** CSA の `$TIME_LIMIT` の形式（`時:分+秒読みの秒数`）と一致するかどうかを返す。 */
export function isCsaTimeLimit(input: string): boolean {
  return /^\d+:\d{2}\+\d+$/.test(input);
}

function comparable(field: KifuHeaderField, value: string): string {
  const trimmed = value.trim();
  if (!DATE_TIME_FIELDS.has(field)) return trimmed;
  return dateTimeToWrite(trimmed) ?? trimmed;
}

/** 保存すると値が変わる項目があるかどうかを返す。前後の空白だけの差と、同じ日時の表記の差は、変更として扱わない。 */
export function hasHeaderChanges(opened: KifuHeaderValues, current: KifuHeaderValues): boolean {
  return KIFU_HEADER_FIELDS.some(
    (field) => comparable(field, opened[field]) !== comparable(field, current[field]),
  );
}

/** 棋譜の情報の入力の検証の結果 */
export type HeaderInputCheck = {
  /** ファイルに書き込む値。変更した項目だけを含む。空文字列は項目の削除を示す */
  changes: Partial<KifuHeaderValues>;
  /** 書き込めない値の項目と、画面に表示する理由。順序は `KIFU_HEADER_FIELDS` と同じ */
  refusals: [KifuHeaderField, string][];
};

/**
 * 棋譜の情報の入力を検証して、書き込む値と、書き込めない項目を返す。
 *
 * 変更していない項目は検証しない。読み込んだ棋譜の値が形式と一致しない場合も、他の項目を保存できる。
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
