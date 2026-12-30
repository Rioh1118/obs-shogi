import { HANDICAP_PRESETS } from "@/entities/kifu/model/handicap";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { headerValue, playerNames } from "@/entities/kifu/lib/playerNames";

export type KifuFact = {
  label: string;
  value: string;
};

const ABSENT = "—";

/**
 * 貼り付けた棋譜を確認するための情報（先手、後手、棋戦、開始日時、手合割）を返す。値がない場合は
 * 「—」を返す。
 *
 * 手合割は、`header` の値ではなく `initial` から作成する。
 */
export function kifuOverview(jkf: JKFData): KifuFact[] {
  const header = jkf.header ?? {};
  const names = playerNames(jkf);

  return [
    { label: "先手", value: names.sente ?? ABSENT },
    { label: "後手", value: names.gote ?? ABSENT },
    { label: "棋戦", value: headerValue(header, "棋戦") ?? ABSENT },
    { label: "開始日時", value: headerValue(header, "開始日時") ?? ABSENT },
    { label: "手合割", value: handicapLabel(jkf) },
  ];
}

function handicapLabel(jkf: JKFData): string {
  const preset = jkf.initial?.preset;
  if (preset === undefined) return "平手";

  const known = HANDICAP_PRESETS.find((p) => p.value === preset);
  if (known) return known.label;

  return "この棋譜の局面";
}
