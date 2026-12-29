import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const ID_LITERAL = /\b(?:id|headingId)="([^"]*)"/g;
const ID_PREFIX = /\bID_PREFIX = "([^"]*)"/;
const OWN_ID = /\$\{ID_PREFIX\}-([a-z0-9-]+)`/g;
const SHARED_ID = /\$\{idPrefix\}-([a-z0-9-]+)`/g;
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const captured = (source: string, pattern: RegExp) =>
  [...source.matchAll(pattern)].map((m) => m[1]);

/** 文字列で記載した `id`、`StartSection` に渡す `headingId`、`ID_PREFIX` を宣言したファイルが作成する `id` */
function elementIds(): { file: string; id: string }[] {
  const sources = tsFiles(SRC, { includeTests: false })
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => ({ file: relative(REPO_ROOT, file), source: readFileSync(file, "utf8") }));
  const shared = sources.flatMap(({ source }) => captured(source, SHARED_ID));

  return sources.flatMap(({ file, source }) => {
    const prefix = ID_PREFIX.exec(source)?.[1];
    const prefixed =
      prefix === undefined
        ? []
        : [...shared, ...captured(source, OWN_ID)].map((name) => `${prefix}-${name}`);
    return [...captured(source, ID_LITERAL), ...prefixed].map((id) => ({ file, id }));
  });
}

describe("JSX の id", () => {
  const ids = elementIds();

  it("走査が空振りしていない", () => {
    expect(ids.length).toBeGreaterThan(30);
  });

  it("kebab で書く", () => {
    const bad = ids.filter(({ id }) => !KEBAB.test(id));
    expect(bad.map(({ file, id }) => `${file}: ${id}`)).toEqual([]);
  });

  it("同じ id を2か所で名乗らない", () => {
    const seen = new Map<string, string>();
    const duplicated: string[] = [];
    for (const { file, id } of ids) {
      const first = seen.get(id);
      if (first !== undefined) duplicated.push(`${id}: ${first} と ${file}`);
      else seen.set(id, file);
    }
    expect(duplicated).toEqual([]);
  });

  it("1つのファイルの中は同じ接頭辞で始める", () => {
    const prefixes = new Map<string, Set<string>>();
    for (const { file, id } of ids) {
      const prefix = id.split("-")[0];
      prefixes.set(file, (prefixes.get(file) ?? new Set()).add(prefix));
    }
    const mixed = [...prefixes]
      .filter(([, set]) => set.size > 1)
      .map(([file, set]) => `${file}: ${[...set].join(", ")}`);
    expect(mixed).toEqual([]);
  });
});
