import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { camelWire, rustEnumVariants, rustStructWireFields } from "./rustEnum";
import { rustFile, SRC } from "./walk";

/**
 * 定跡のコマンドが返す形（Rust の `BookInfo` ほか）が、TS の写しと同じ欄と値の名前を持つこと。
 *
 * 写しは手で書いていて、片方にだけ欄を足しても tsc と cargo test は通る。TS にだけある欄は常に
 * `undefined` になり、画面はそれを「欄が無い」として黙って出す。失敗の種別は `bookErrorCodes.test.ts` が見る。
 */
const TYPES_RS = rustFile("book", "types.rs");
const WALK_RS = rustFile("book", "walk.rs");
const TS = join(SRC, "entities", "book", "model", "types.ts");
const tsSource = readFileSync(TS, "utf8");

function tsFields(name: string): string[] {
  const start = tsSource.indexOf(`export type ${name} = {`);
  if (start < 0) throw new Error(`${name} の宣言が無い`);
  const body = tsSource.slice(start, tsSource.indexOf("\n};", start));
  return [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
}

function tsUnion(name: string): string[] {
  const declaration = new RegExp(`export type ${name} = ([^;]+);`).exec(tsSource);
  if (!declaration) throw new Error(`${name} の宣言が無い`);
  return [...declaration[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

describe("定跡の線", () => {
  it.each([
    { name: "BookMove", rust: TYPES_RS },
    { name: "BookInfo", rust: TYPES_RS },
    { name: "BookLine", rust: WALK_RS },
  ])("$name の欄が同じ名前", ({ name, rust }) => {
    const rustFields = rustStructWireFields(rust, name);
    expect(rustFields.length, "Rust の欄を拾えていない").toBeGreaterThan(2);

    expect(
      tsFields(name).sort(),
      `Rust と TS の ${name} の欄が食い違う。片方にだけ足していないか`,
    ).toEqual([...rustFields].sort());
  });

  it.each([
    { name: "BookFormat", rust: TYPES_RS },
    { name: "BookWalkStop", rust: WALK_RS },
  ])("$name の値の名前が同じ", ({ name, rust }) => {
    const variants = rustEnumVariants(rust, name).map(camelWire);
    expect(variants.length, "バリアントを拾えていない").toBeGreaterThan(2);

    expect(tsUnion(name).sort()).toEqual([...variants].sort());
  });
});
