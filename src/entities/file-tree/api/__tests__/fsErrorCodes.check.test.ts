import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rustFile } from "@/__tests__/walk";
import { FS_ERRORS } from "@/entities/file-tree/api/error";

const RUST_ENUM = rustFile("error.rs");
const TS_CODES = Object.keys(FS_ERRORS);

// `kifu_format_unknown` は、TypeScript が棋譜の形式を判定するので、Rust は返さない。
// `config_write_failed` は、ファイルの操作の後に、別の Tauri コマンドで実行する設定の保存の失敗である。
const TS_ONLY = ["kifu_format_unknown", "kifu_parse_failed", "config_write_failed"];

function block(source: string, open: RegExp, from: string): string {
  const start = source.match(open);
  if (start?.index === undefined) throw new Error(`${from} に ${open} が無い`);

  const rest = source.slice(start.index + start[0].length);
  const end = rest.indexOf("}");
  if (end < 0) throw new Error(`${from} の ${open} が閉じていない`);
  return rest.slice(0, end);
}

function rustCodes(): string[] {
  const source = readFileSync(RUST_ENUM, "utf8");
  expect(
    source,
    "FsErrorCode の serde 表記が snake_case でなくなると、この検査の前提が崩れる",
  ).toContain('#[serde(rename_all = "snake_case")]');

  return [...block(source, /pub enum FsErrorCode \{/, "error.rs").matchAll(/^\s*(\w+),$/gm)].map(
    (m) => m[1].replace(/(?<!^)([A-Z])/g, "_$1").toLowerCase(),
  );
}

describe("FsErrorCode", () => {
  it("Rust の code が TS の union に全部ある", () => {
    const ts = new Set(TS_CODES);
    const missing = rustCodes().filter((code) => !ts.has(code));

    expect(
      missing,
      [
        "Rust だけにある code。TS 側では isFsErrorCode を通らず unknown に落ちる。",
        "src/entities/file-tree/api/error.ts の FS_ERRORS に足すこと。",
        ...missing,
      ].join("\n"),
    ).toEqual([]);
  });

  it("TS だけにある code は、Rust が返さないと分かっているものだけ", () => {
    const rust = new Set(rustCodes());
    const extra = TS_CODES.filter((code) => !rust.has(code) && !TS_ONLY.includes(code));

    expect(
      extra,
      [
        "Rust に無い code が TS にある。Rust 側の変種を消したなら TS からも消すこと。",
        "TS 側だけで作る code なら、この検査の TS_ONLY に理由と一緒に並べること。",
        ...extra,
      ].join("\n"),
    ).toEqual([]);
  });
});
