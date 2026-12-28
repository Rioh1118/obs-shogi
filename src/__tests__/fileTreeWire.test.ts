import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rustFile, SRC } from "@/__tests__/walk";

const RUST_STRUCT = rustFile("workspace", "types.rs");
const TS_WIRE = join(SRC, "entities", "file-tree", "api", "rust-types.ts");
const TS_ADAPTER = join(SRC, "entities", "file-tree", "api", "adapter.ts");

const DROPPED: Record<string, string> = {};

function block(source: string, open: RegExp, from: string): string {
  const start = source.match(open);
  if (start?.index === undefined) throw new Error(`${from} に ${open} が無い`);

  const rest = source.slice(start.index + start[0].length);
  const end = rest.indexOf("\n}");
  if (end < 0) throw new Error(`${from} の ${open} が閉じていない`);
  return rest.slice(0, end);
}

function rustFields(): string[] {
  const source = readFileSync(RUST_STRUCT, "utf8");
  const body = block(source, /pub struct FileTreeNode \{/, "types.rs");

  const fields: string[] = [];
  let rename: string | null = null;

  for (const line of body.split("\n")) {
    const renamed = line.match(/#\[serde\([^)]*rename\s*=\s*"([^"]+)"/);
    if (renamed) rename = renamed[1];

    const field = line.match(/^\s*pub (\w+):/);
    if (!field) continue;

    fields.push(rename ?? field[1]);
    rename = null;
  }
  return fields;
}

function wireFields(): string[] {
  const source = readFileSync(TS_WIRE, "utf8");
  return [
    ...block(source, /export type RustFileTreeNode = \{/, "rust-types.ts").matchAll(
      /^ {2}(\w+)\??:/gm,
    ),
  ].map((m) => m[1]);
}

describe("FileTreeNode の受け渡し", () => {
  it("Rust の欄が TS の型に全部ある", () => {
    const wire = new Set(wireFields());
    const missing = rustFields().filter((field) => !wire.has(field));

    expect(
      missing,
      [
        "Rust だけにある欄。TS 側は宣言していないので、値は届いても誰も読めない。",
        "src/entities/file-tree/api/rust-types.ts に足すこと。",
        ...missing,
      ].join("\n"),
    ).toEqual([]);
  });

  it("型の欄は adapter が写している", () => {
    const adapter = readFileSync(TS_ADAPTER, "utf8");
    const unread = wireFields().filter(
      (field) => !DROPPED[field] && !adapter.includes(`r.${field}`),
    );

    expect(
      unread,
      [
        "型にあるのに adapter が読んでいない欄。IPC の境界で捨てている。",
        "写すか、捨てる理由を fileTreeWire.test.ts の DROPPED に書くこと。",
        ...unread,
      ].join("\n"),
    ).toEqual([]);
  });

  it("捨てる理由の一覧に、実在しない欄が残っていない", () => {
    const wire = new Set(wireFields());
    const stale = Object.keys(DROPPED).filter((field) => !wire.has(field));

    expect(stale, ["DROPPED に無い欄が並んでいる。消すこと。", ...stale].join("\n")).toEqual([]);
  });

  it("捨てると書いた欄を、adapter が実は読んでいる、が起きない", () => {
    const adapter = readFileSync(TS_ADAPTER, "utf8");
    const lying = Object.keys(DROPPED).filter((field) => adapter.includes(`r.${field}`));

    expect(
      lying,
      ["DROPPED に並んでいるのに adapter が読んでいる。行を消すこと。", ...lying].join("\n"),
    ).toEqual([]);
  });

  it("欄を1つも読めていないなら、切り出しが壊れている", () => {
    expect(rustFields().length).toBeGreaterThan(4);
    expect(wireFields().length).toBeGreaterThan(4);
  });
});
