import type { JKFData } from "@/entities/kifu/model/jkf";

export type PlayerNames = {
  readonly sente: string | null;
  readonly gote: string | null;
};

export const NO_PLAYER_NAMES: PlayerNames = Object.freeze({ sente: null, gote: null });

/** ヘッダの欄の値を返す。前後の空白を落として空になった欄は無いものとして `null` */
export function headerValue(header: Record<string, string>, key: string): string | null {
  const value = (header[key] ?? "").trim();
  return value.length > 0 ? value : null;
}

/** 平手でない手合割か。ヘッダの `手合割` は見ない（KIF と KI2 から読むと `header` に残らない） */
export function isHandicap(jkf: JKFData): boolean {
  const preset = jkf.initial?.preset;
  return preset !== undefined && preset !== "HIRATE" && preset !== "OTHER";
}

/**
 * 対局者名を読み書きする `header` のキー。
 *
 * 値のある方を使う。両方に値があれば `先手`（`後手`）。棋譜検索（`gameInfoOf`）と同じ順なので、
 * 盤に出る名前とダイアログで直した名前で、棋譜検索にも当たる。
 * どちらにも値が無ければ、駒落ちでは `下手`（`上手`）、ほかでは `先手`（`後手`）に書く。
 *
 * 画面に出す名前（`playerNames`）と、棋譜の情報のダイアログが書き換える欄は、
 * 必ずこのキーで揃える。別々に選ぶと、両方の欄を持つ棋譜で、直した名前が盤に出ない。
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
 * 棋譜のヘッダから、画面に出す対局者名を取り出す。**欄名を読む側に散らさない。**
 *
 * どの欄を読むかは `playerHeaderKeys`。駒落ちの棋譜は KIF で `下手` `上手` と書かれる。棋譜検索（`gameInfoOf`）と同じ順。
 *
 * `"先手"` / `"後手"` は JKF の語彙なので、読む側（`widgets/`）に散らすと
 * 同じ棋譜について画面ごとに違う答えが出る。実際に、空白だけの欄を
 * 片方は「無い」、片方は「空文字」として扱っていた。
 *
 * 欠けているかは `null` で1つに決める。前後の空白を落として空になったら無い。
 * 無いときに何を出すか（`—` か「先手」か）は表示の判断なので、呼び出し側に残す。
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
