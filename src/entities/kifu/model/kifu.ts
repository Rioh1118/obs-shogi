import type { InitialPresetString, JKFState } from "@/entities/kifu/model/jkf";
import type { KifuFormat as WireKifuFormat } from "@/shared/api/wire.gen";

/** 棋譜を保存できる形式の選択肢。`value` はファイルの拡張子である */
export const KIFU_FORMAT_OPTIONS = [
  { value: "kif", label: "kif" },
  { value: "ki2", label: "ki2" },
  { value: "csa", label: "csa" },
  { value: "jkf", label: "jkf" },
] as const satisfies readonly { value: WireKifuFormat; label: string }[];

export type KifuFormat = (typeof KIFU_FORMAT_OPTIONS)[number]["value"];

const KNOWN_EXTENSION = new RegExp(
  `\\.(${KIFU_FORMAT_OPTIONS.map((option) => option.value).join("|")})$`,
  "i",
);

/**
 * 入力した名前と形式から、棋譜のファイルの名前を返す。`name` の末尾に `KIFU_FORMAT_OPTIONS` の
 * 拡張子がある場合は、`format` の拡張子に変更する。拡張子を除いた名前が空の場合は、空の文字列を返す
 */
export function kifuFileName(name: string, format: KifuFormat): string {
  const base = name.trim().replace(KNOWN_EXTENSION, "").trim();
  return base ? `${base}.${format}` : "";
}

export type KifuCreationOptions = {
  fileName: string;
  format: KifuFormat;

  gameInfo: {
    black?: string;
    white?: string;
    date?: string;
  };

  /** 指し手のコメントとして、開始局面に保存する文 */
  comment?: string;

  initialPosition: {
    preset: InitialPresetString;
    data?: JKFState;
  };
};
