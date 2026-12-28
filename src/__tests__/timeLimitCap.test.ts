import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustFile, SRC } from "@/__tests__/walk";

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

function valueIn(path: string, name: string): number {
  const source = readFileSync(path, "utf8");
  const hit = source.match(new RegExp(`const\\s+${name}\\b[^=]*=\\s*([^;]+);`));

  expect(hit, `${path} に ${name} の定義が見つからない`).not.toBeNull();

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

    expect(rustValue, "Rust 側の値を読めていない").toBeGreaterThan(0);
    expect(
      tsValue,
      `上限が食い違うと、ダイアログが通る値を断るか、断られる値で押せてしまう（Rust: ${rustValue}）`,
    ).toBe(rustValue);
  });
});
