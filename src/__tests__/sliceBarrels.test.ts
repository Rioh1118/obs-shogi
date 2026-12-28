import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const LAYERS_WITH_SLICES = ["entities", "features", "widgets"];

const REEXPORT =
  /export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+["']@\/[\w-]+\/[\w-]+\/([\w./-]+)["']/g;

function publicModules(): Map<string, string[]> {
  const found = new Map<string, string[]>();

  for (const layer of LAYERS_WITH_SLICES) {
    const layerDir = join(SRC, layer);
    for (const entry of readdirSync(layerDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;

      let barrel: string;
      try {
        barrel = readFileSync(join(layerDir, entry.name, "index.ts"), "utf8");
      } catch {
        continue;
      }

      const slice = `@/${layer}/${entry.name}`;
      const modules = [...barrel.matchAll(REEXPORT)].map(
        (match) => `${slice}/${match[1].replace(/\.tsx?$/, "")}`,
      );
      if (modules.length > 0) found.set(slice, modules);
    }
  }

  return found;
}

function mocks(source: string, moduleName: string): boolean {
  return source
    .split("vi.mock(")
    .some((after, i) => i > 0 && after.trimStart().startsWith(`"${moduleName}"`));
}

// TODO(#216): `index.ts` がないスライスも検査の対象にする。
describe("スライスの公開境界", () => {
  it("barrel が公開しているものを、スライスの外から直に読まない", () => {
    const slices = publicModules();
    expect(slices.size, "barrel を持つスライスを拾えていない").toBeGreaterThan(5);

    const offenders: string[] = [];

    for (const file of tsFiles(SRC)) {
      const source = readFileSync(file, "utf8");
      const name = relative(REPO_ROOT, file);

      for (const [slice, modules] of slices) {
        if (name.startsWith(`${slice.replace("@/", "src/")}/`)) continue;

        for (const moduleName of modules) {
          if (!source.includes(`"${moduleName}"`)) continue;
          if (mocks(source, moduleName)) continue;
          offenders.push(`${name}  ${moduleName}  → "${slice}"`);
        }
      }
    }

    expect(
      offenders,
      [
        "スライスの barrel が公開しているモジュールを、外から直に読んでいる。",
        "同じ物が2通りの経路で入ると、barrel は公開境界として働かない。",
        ...offenders,
      ].join("\n"),
    ).toEqual([]);
  });
});
