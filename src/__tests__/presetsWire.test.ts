import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC } from "@/__tests__/walk";
import { camelField, camelWire, rustEnumVariants, rustStructFields } from "@/__tests__/rustEnum";

const RUST = join(REPO_ROOT, "src-tauri", "crates", "settings", "src", "presets.rs");
const TS_TYPES = join(SRC, "entities", "engine-presets", "api", "rust-types.ts");

const rustVariants = (name: string) => rustEnumVariants(RUST, name);
const wireName = camelWire;

function tsDeclaration(name: string): string {
  const source = readFileSync(TS_TYPES, "utf8");
  const head = `export type ${name} =`;
  const start = source.indexOf(head);
  if (start < 0) throw new Error(`写しに ${name} の宣言が無い`);
  const body = source.slice(start + head.length);
  const end = body.indexOf(";\n");
  return body
    .slice(0, end)
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line))
    .join("\n");
}

describe("プリセットのファイルの種類の受け渡し", () => {
  it("読み込みで起きたこと（PresetsLoadNotice）が TS の写しに全部ある", () => {
    const variants = rustVariants("PresetsLoadNotice");
    expect(variants.length, "バリアントを拾えていない").toBeGreaterThan(4);

    const kinds = new Set(
      [...tsDeclaration("PresetsLoadNotice").matchAll(/kind: "(\w+)"/g)].map((m) => m[1]),
    );
    expect(kinds.size, "写しの kind を拾えていない").toBeGreaterThan(4);

    const missing = variants.map(wireName).filter((wire) => !kinds.has(wire));
    expect(
      missing,
      "Rust だけにある種類。api/rust-types.ts の PresetsLoadNotice と presetsFileNotice.ts の表に足すこと",
    ).toEqual([]);
  });

  it("保存を断った理由（SaveFailureKind）が TS の写しに全部ある", () => {
    const variants = rustVariants("SaveFailureKind");
    expect(variants.length, "バリアントを拾えていない").toBeGreaterThan(2);

    const members = new Set(
      [...tsDeclaration("SaveFailureKind").matchAll(/"(\w+)"/g)].map((m) => m[1]),
    );
    const missing = variants.map(wireName).filter((wire) => !members.has(wire));
    expect(
      missing,
      "Rust だけにある種類。api/rust-types.ts の SaveFailureKind と PRESETS_SAVE_NOTICES に足すこと",
    ).toEqual([]);
  });

  it("読み込みの結果（LoadedPresets）の欄が TS の写しと同じ綴り", () => {
    const fields = rustStructFields(RUST, "LoadedPresets").map(camelField);
    expect(fields.length, "欄を拾えていない").toBeGreaterThan(3);

    const source = readFileSync(TS_TYPES, "utf8");
    const start = source.indexOf("export type LoadedPresets = {");
    expect(start, "写しに LoadedPresets の宣言が無い").toBeGreaterThanOrEqual(0);
    const body = source.slice(start, source.indexOf("\n};", start));
    const declared = new Set([...body.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]));
    expect([...declared].sort()).toEqual([...fields].sort());
  });
});
