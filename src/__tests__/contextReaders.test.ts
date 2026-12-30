import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { SRC, tsFiles } from "@/__tests__/walk";

const ENTITIES = join(SRC, "entities");

const AWAITING_READER: string[] = [];

function contextTypeNames(source: string): string[] {
  return [...source.matchAll(/createContext<([A-Z]\w*)/g)].map((match) => match[1]);
}

function membersOf(source: string, name: string): string[] | null {
  const body = new RegExp(`export type ${name} = [^{]*\\{\\n([\\s\\S]*?)\\n\\};`).exec(source)?.[1];
  if (body === undefined) return null;
  return [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((match) => match[1]);
}

type Source = { path: string; text: string };

/** `model` の中のファイルのうち、`useContext` を呼び出すフックを使用して、Context の値を使用するファイルを返す */
function readersInModel(inside: Source[]): Source[] {
  const hooks = inside
    .filter((file) => /\buseContext\(/.test(file.text))
    .flatMap((file) => [...file.text.matchAll(/export function (use\w+)/g)].map((m) => m[1]));
  return inside.filter(
    (file) =>
      !/\buseContext\(|\bcreateContext\b/.test(file.text) &&
      hooks.some((hook) => new RegExp(`\\b${hook}\\(`).test(file.text)),
  );
}

function productionSources(): Source[] {
  return tsFiles(SRC)
    .filter((path) => !/(__tests__|\.test\.tsx?$)/.test(path))
    .map((path) => ({ path, text: readFileSync(path, "utf8") }));
}

function scan() {
  const files = productionSources();
  const dead: string[] = [];
  const unresolved: string[] = [];
  let contexts = 0;

  for (const slice of readdirSync(ENTITIES)) {
    const model = join(ENTITIES, slice, "model");
    const inside = files.filter((file) => file.path.startsWith(`${model}/`));
    const outside = [
      ...files.filter((file) => !file.path.startsWith(`${model}/`)),
      ...readersInModel(inside),
    ];

    for (const name of inside.flatMap((file) => contextTypeNames(file.text))) {
      contexts += 1;
      const declared = inside.flatMap((file) => {
        const members = membersOf(file.text, name);
        return members ? [{ file, members }] : [];
      });
      if (declared.length === 0) unresolved.push(name);

      for (const { file, members } of declared) {
        for (const member of members) {
          const word = new RegExp(`\\b${member}\\b`);
          if (!outside.some((other) => word.test(other.text))) {
            dead.push(`${relative(SRC, file.path)}: ${member}`);
          }
        }
      }
    }
  }
  return { dead, unresolved, contexts };
}

describe("Context の欄の読み手", () => {
  test("型の名前と欄を拾う", () => {
    expect(
      contextTypeNames("createContext<AType | null>(null); createContext<string>('')"),
    ).toEqual(["AType"]);
    expect(
      membersOf(
        "export type A = State & {\n  a: () => void;\n  /** doc */\n  b?: string;\n};",
        "A",
      ),
    ).toEqual(["a", "b"]);
    expect(membersOf("export type B = {\n  a: string;\n};", "A")).toBeNull();
  });

  test("全部の Context の型を引けている", () => {
    const { unresolved, contexts } = scan();

    expect(unresolved).toEqual([]);
    expect(contexts).toBeGreaterThanOrEqual(11);
  });

  test("読み手の無い欄が無い", () => {
    expect(scan().dead.sort()).toEqual([...AWAITING_READER].sort());
  });
});
