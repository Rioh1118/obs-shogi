import { HANDICAP_PRESETS } from "@/entities/kifu/model/handicap";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { headerValue, playerNames } from "@/entities/kifu/lib/playerNames";

export type KifuFact = {
  label: string;
  value: string;
};

const ALWAYS = new Set(["先手", "後手", "棋戦", "開始日時", "手合割"]);

const INTERNAL = new Set(["note"]);

const ABSENT = "—";

/**
 * 棋譜の情報を、画面に表示する順序で返す。先手、後手、棋戦、開始日時、手合割は、値がない場合も
 * 「—」で返す。その他の項目は、値がある場合だけ、`header` の順序で返す。
 * `note` は返さない。
 *
 * 手合割は、`header` の値ではなく `initial` から作成する。
 */
export function kifuOverview(jkf: JKFData): KifuFact[] {
  const header = jkf.header ?? {};
  const names = playerNames(jkf);

  const facts: KifuFact[] = [
    { label: "先手", value: names.sente ?? ABSENT },
    { label: "後手", value: names.gote ?? ABSENT },
    { label: "棋戦", value: headerValue(header, "棋戦") ?? ABSENT },
    { label: "開始日時", value: headerValue(header, "開始日時") ?? ABSENT },
    { label: "手合割", value: handicapLabel(jkf) },
  ];

  const shown = new Set(ALWAYS);
  if (headerValue(header, "先手") === null) shown.add("下手");
  if (headerValue(header, "後手") === null) shown.add("上手");

  for (const [key, raw] of Object.entries(header)) {
    if (shown.has(key) || INTERNAL.has(key)) continue;
    const value = raw.trim();
    if (value.length > 0) facts.push({ label: key, value });
  }

  return facts;
}

function handicapLabel(jkf: JKFData): string {
  const preset = jkf.initial?.preset;
  if (preset === undefined) return "平手";

  const known = HANDICAP_PRESETS.find((p) => p.value === preset);
  if (known) return known.label;

  return "この棋譜の局面";
}
