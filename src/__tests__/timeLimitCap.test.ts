import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustFile, SRC } from "@/__tests__/walk";

/**
 * 開始のダイアログが写している Rust の上限が、Rust と一致していることを見る。
 *
 * 写しを置いているのは、押す前に断るため。上限を知らないダイアログは、超えた値でも押せてしまい、
 * `start_game` に英文（`main time must not exceed …`）で断られる。どの欄が悪いかは読めない。
 *
 * 片方を動かしても両方のコンパイラが緑で通る。Rust 側の doc は「足りなくなったら上げてよい」と
 * 言っているので、上げた回にこちらが取り残されると、通る値をダイアログが断り続ける。
 *
 * 両方をデータとして読む。`src/__tests__` はレイヤに依存しない（`testsLayerBoundary.test.ts`）ので
 * import では読めない。
 */

const DIALOG_LIB = join(SRC, "widgets", "game-start", "lib");

const COPIES = [
  {
    name: "MAX_TIME_MS",
    what: "持ち時間・秒読み・加算の上限",
    rust: rustFile("engine", "game", "types.rs"),
    ts: join(DIALOG_LIB, "timeControl.ts"),
  },
  {
    name: "MAX_NAME_BYTES",
    what: "対局者の名前の上限",
    rust: rustFile("engine", "game", "input.rs"),
    ts: join(DIALOG_LIB, "player.ts"),
  },
] as const;

/**
 * 定数の右辺を評価した値。
 *
 * 式のまま比べない。綴りは `24 * 60 * 60 * 1000` と `86_400_000` のどちらでも書けるうえ、
 * Rust には型注釈（`: u64`）が挟まる。値で比べる。
 */
function valueIn(path: string, name: string): number {
  const source = readFileSync(path, "utf8");
  // 宣言だけを拾う。名前を使う行（`if name.len() > MAX_NAME_BYTES`）を拾わない
  const hit = source.match(new RegExp(`const\\s+${name}\\b[^=]*=\\s*([^;]+);`));

  expect(hit, `${path} に ${name} の定義が見つからない`).not.toBeNull();

  // 数と演算子だけを残す。`_` の桁区切りは両言語にあるので落とす
  const expression = hit![1].replace(/_/g, "").trim();
  expect(expression, `${path} の ${name} が数式ではない`).toMatch(/^[\d\s*]+$/);

  return expression
    .split("*")
    .map((term) => Number(term.trim()))
    .reduce((product, term) => product * term, 1);
}

describe("開始のダイアログが写している Rust の上限", () => {
  it.each(COPIES)("$what（$name）が Rust と同じ値", ({ name, rust, ts }) => {
    const rustValue = valueIn(rust, name);
    const tsValue = valueIn(ts, name);

    // 「0 と 0 が一致した」を緑にしない（読めていないだけの回）
    expect(rustValue, "Rust 側の値を読めていない").toBeGreaterThan(0);
    expect(
      tsValue,
      `上限が食い違うと、ダイアログが通る値を断るか、断られる値で押せてしまう（Rust: ${rustValue}）`,
    ).toBe(rustValue);
  });
});
