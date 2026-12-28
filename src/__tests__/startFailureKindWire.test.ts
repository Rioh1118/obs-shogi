import { readFileSync } from "node:fs";
import { camelWire, rustEnumVariants } from "@/__tests__/rustEnum";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustFile, SRC } from "@/__tests__/walk";

const RUST_ENUM = rustFile("engine", "types.rs");
const TS_WIRE = join(SRC, "entities", "engine", "api", "rust-types.ts");

const rustVariants = () => rustEnumVariants(RUST_ENUM, "StartFailureKind");
const wireName = camelWire;

function unionMembers(): string[] {
  const source = readFileSync(TS_WIRE, "utf8");
  const start = source.indexOf("export type StartFailureKind =");
  if (start < 0) throw new Error("写しに StartFailureKind の宣言が無い");

  const body = source.slice(start + "export type StartFailureKind =".length);
  const end = body.indexOf(";");
  if (end < 0) throw new Error("union が `;` で終わっていない");

  return body
    .slice(0, end)
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line))
    .join("\n")
    .split("|")
    .map((member) => member.trim().replace(/^"|"$/g, ""))
    .filter((member) => member.length > 0);
}

describe("StartFailureKind の受け渡し", () => {
  it("Rust の起動の失敗の種類が TS の写しに全部ある", () => {
    const variants = rustVariants();
    expect(variants.length, "バリアントを1つも拾えていない").toBeGreaterThan(4);

    const union = new Set(unionMembers());
    expect(union.size, "union の綴りを1つも拾えていない").toBeGreaterThan(4);

    const missing = variants.map(wireName).filter((wire) => !union.has(wire));

    expect(
      missing,
      [
        "Rust だけにある起動の失敗の種類。フロントは `unknown` に落として汎用の帯を出す。",
        "src/entities/engine/api/rust-types.ts の union に足し、tsc が指す表",
        "（`START_FAILURE_KINDS` と `ENGINE_START_FAILURE_NOTICES`）を埋めること。",
        ...missing,
      ].join("\n"),
    ).toEqual([]);
  });

  it("Rust の起動の警告の種類が TS の写しに全部ある", () => {
    const variants = rustEnumVariants(RUST_ENUM, "StartWarning");
    expect(variants.length, "バリアントを拾えていない").toBeGreaterThan(4);

    const source = readFileSync(TS_WIRE, "utf8");
    const start = source.indexOf("export type StartWarning =");
    expect(start, "写しに StartWarning の宣言が無い").toBeGreaterThanOrEqual(0);
    const body = source.slice(start, source.indexOf(";\n", start));
    const kinds = new Set([...body.matchAll(/kind: "(\w+)"/g)].map((m) => m[1]));

    const missing = variants.map(camelWire).filter((wire) => !kinds.has(wire));
    expect(
      missing,
      "Rust だけにある警告の種類。api/rust-types.ts の StartWarning と startWarningNotice.ts に足すこと",
    ).toEqual([]);
  });
});
