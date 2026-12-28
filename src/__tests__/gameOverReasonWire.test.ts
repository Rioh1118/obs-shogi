import { readFileSync } from "node:fs";
import { camelWire, rustEnumVariants } from "@/__tests__/rustEnum";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustFile, SRC } from "@/__tests__/walk";

const RUST_ENUM = rustFile("engine", "game", "types.rs");
const TS_WIRE = join(SRC, "entities", "game-session", "api", "rust-types.ts");

const rustVariants = () => rustEnumVariants(RUST_ENUM, "GameOverReason");
const wireName = camelWire;

function unionMembers(): string[] {
  const source = readFileSync(TS_WIRE, "utf8");
  const start = source.indexOf("export type GameOverReason =");
  if (start < 0) throw new Error("写しに GameOverReason の宣言が無い");

  const body = source.slice(start + "export type GameOverReason =".length);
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

describe("GameOverReason の受け渡し", () => {
  it("Rust の理由が TS の写しに全部ある", () => {
    const variants = rustVariants();
    expect(variants.length, "バリアントを1つも拾えていない").toBeGreaterThan(4);

    const union = new Set(unionMembers());
    expect(union.size, "union の綴りを1つも拾えていない").toBeGreaterThan(4);

    const missing = variants.map(wireName).filter((wire) => !union.has(wire));

    expect(
      missing,
      [
        "Rust だけにある終局の理由。画面は知らない値を受け取って `undefined` を描く。",
        "src/entities/game-session/api/rust-types.ts の union と、",
        "src/widgets/play-view/lib/result.ts の `REASON_LABEL` の両方に足すこと。",
        ...missing,
      ].join("\n"),
    ).toEqual([]);
  });
});
