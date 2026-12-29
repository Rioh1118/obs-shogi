import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

const SNAKE_CASE = /`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g;

function tracked(...paths: string[]): string[] {
  return execFileSync("git", ["ls-files", "-z", "--", ...paths], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 1 << 26,
  })
    .split("\0")
    .filter(Boolean);
}

const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");

describe("仕様書が参照する識別子", () => {
  it("`snake_case` の識別子は、コードに存在する", () => {
    const code = tracked("src/*.ts", "src/*.tsx", "src-tauri/*.rs", "src-tauri/*.json");
    const known = new Set(code.flatMap((file) => read(file).match(/\w+/g) ?? []));

    const cited = tracked("docs/spec/*.md").flatMap((file) =>
      read(file)
        .split("\n")
        .flatMap((line, i) =>
          [...line.matchAll(SNAKE_CASE)].map(([, name]) => ({ at: `${file}:${i + 1}`, name })),
        ),
    );
    expect(cited.length, "仕様書から識別子を読み取れていない").toBeGreaterThan(50);

    const missing = cited.filter(({ name }) => !known.has(name));
    expect(
      missing.map(({ at, name }) => `${at} ${name}`),
      "仕様書が、存在しない識別子を参照している。名前を変更した場合は、仕様書も変更する",
    ).toEqual([]);
  });
});
