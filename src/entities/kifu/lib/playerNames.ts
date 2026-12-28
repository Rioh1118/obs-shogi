import type { JKFData } from "@/entities/kifu/model/jkf";

/** 画面に表示する対局者の名前。棋譜に名前がない場合は `null` である */
export type PlayerNames = {
  readonly sente: string | null;
  readonly gote: string | null;
};

export const NO_PLAYER_NAMES: PlayerNames = Object.freeze({ sente: null, gote: null });

/**
 * 棋譜の情報の項目の値を、前後の空白を除いて返す。項目がない場合と、空白だけの場合は `null` を返す
 */
export function headerValue(header: Record<string, string>, key: string): string | null {
  const value = (header[key] ?? "").trim();
  return value.length > 0 ? value : null;
}

/**
 * 手合割が平手ではないかどうかを、`initial.preset` から判定する。開始局面を指定した
 * 棋譜（`OTHER`）と、`initial` がない棋譜は、偽を返す。棋譜の情報の「手合割」は使用しない
 */
export function isHandicap(jkf: JKFData): boolean {
  const preset = jkf.initial?.preset;
  return preset !== undefined && preset !== "HIRATE" && preset !== "OTHER";
}

/**
 * 対局者の名前を読み書きする、`header` のキーを返す。
 *
 * 値がある項目のキーを返す。両方に値がある場合は「先手」と「後手」、どちらにも値がない場合は、
 * 駒落ちでは「下手」と「上手」、その他では「先手」と「後手」を返す。
 */
export function playerHeaderKeys(jkf: JKFData): { sente: string; gote: string } {
  const header = jkf.header ?? {};
  const handicap = isHandicap(jkf);
  const pick = (plain: string, handicapped: string) => {
    if (headerValue(header, plain) !== null) return plain;
    if (headerValue(header, handicapped) !== null) return handicapped;
    return handicap ? handicapped : plain;
  };
  return { sente: pick("先手", "下手"), gote: pick("後手", "上手") };
}

/**
 * 画面に表示する対局者の名前を返す。`header` のキーは `playerHeaderKeys` が決定する。`jkf` が
 * `null` の場合は、`NO_PLAYER_NAMES` を返す
 */
export function playerNames(jkf: JKFData | null): PlayerNames {
  if (jkf === null) return NO_PLAYER_NAMES;
  const header = jkf.header ?? {};
  const keys = playerHeaderKeys(jkf);
  return {
    sente: headerValue(header, keys.sente),
    gote: headerValue(header, keys.gote),
  };
}
