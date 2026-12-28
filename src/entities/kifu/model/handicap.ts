import type { InitialPresetString } from "@/entities/kifu/model/jkf";

export type HandicapOption<T extends string> = {
  value: T;
  label: string;
};

/** 手合割の選択肢。並び順は画面の表示の順序で、先頭が `DEFAULT_HANDICAP` になる */
export const HANDICAP_PRESETS = [
  { value: "HIRATE", label: "平手" },
  { value: "KY", label: "香落ち" },
  { value: "KY_R", label: "右香落ち" },
  { value: "KA", label: "角落ち" },
  { value: "HI", label: "飛車落ち" },
  { value: "2", label: "二枚落ち" },
  { value: "3", label: "三枚落ち" },
  { value: "4", label: "四枚落ち" },
  { value: "5", label: "五枚落ち" },
  { value: "5_L", label: "左五枚落ち" },
  { value: "6", label: "六枚落ち" },
  { value: "8", label: "八枚落ち" },
  { value: "10", label: "十枚落ち" },
] as const satisfies readonly HandicapOption<InitialPresetString>[];

/**
 * `HANDICAP_PRESETS` にある手合割。JKF の `initial.preset` の値のうち、`OTHER` と `HIKY` は含まない
 */
export type HandicapPreset = (typeof HANDICAP_PRESETS)[number]["value"];

export const DEFAULT_HANDICAP: HandicapPreset = HANDICAP_PRESETS[0].value;
