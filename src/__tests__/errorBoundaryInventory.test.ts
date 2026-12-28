import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const LABEL_ENTRY = /^\s{2}(\w+): "([^"]+)",$/gm;

const BOUNDARY_SOURCE = join(SRC, "shared/ui/AppErrorBoundary.tsx");

function declaredLabels(): { key: string; label: string }[] {
  const body = readFileSync(BOUNDARY_SOURCE, "utf8");
  const start = body.indexOf("export const BOUNDARY_LABELS");
  expect(start, "`BOUNDARY_LABELS` が見つからない").toBeGreaterThan(0);
  const block = body.slice(start, body.indexOf("} as const;", start));

  return [...block.matchAll(LABEL_ENTRY)].map((match) => ({ key: match[1], label: match[2] }));
}

function usageCounts(): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  for (const { key } of declaredLabels()) seen.set(key, []);

  for (const file of tsFiles(SRC)) {
    if (file.includes("__tests__")) continue;
    if (file === BOUNDARY_SOURCE) continue;
    const body = readFileSync(file, "utf8");
    for (const [key, files] of seen) {
      const uses = body.split(`BOUNDARY_LABELS.${key}`).length - 1;
      for (let at = 0; at < uses; at += 1) files.push(relative(REPO_ROOT, file));
    }
  }
  return seen;
}

describe("境界の一覧", () => {
  it("`BOUNDARY_LABELS` から一覧を取得できている", () => {
    expect(declaredLabels().length, "`BOUNDARY_LABELS` の行を1つも読めていない").toBeGreaterThan(4);
  });

  it("1つの鍵を2箇所で使っていない", () => {
    const wrong = [...usageCounts().entries()]
      .filter(([, files]) => files.length !== 1)
      .map(
        ([key, files]) =>
          `${key}: ${files.length === 0 ? "どこからも使われていない" : files.join(" / ")}`,
      );

    expect(
      wrong,
      [
        "**同じ名乗りの境界が2枚あると、どちらが受けたかを画面からもログからも特定できない。**",
        "内側の1枚を外しても外側が同じ画面で受けるので、退行が見えない。",
        "使われていない鍵は、境界を外したのに一覧と表が残っている合図。",
        ...wrong,
      ].join("\n"),
    ).toEqual([]);
  });
});

describe("案内が名指しするボタン", () => {
  const SOURCE = join(SRC, "shared/ui/error-fallback/ErrorFallbackBody.tsx");

  const sources = () => tsFiles(SRC).filter((file) => !file.includes("__tests__"));

  it("走査する対象を拾えている", () => {
    expect(sources().length, "`src/` の `.ts`/`.tsx` を1つも読めていない").toBeGreaterThan(100);
    expect(
      readFileSync(SOURCE, "utf8").includes(`RETRY_LABEL = "再表示"`),
      "出典の綴りが変わった。ここを直すなら、この走査が見る綴りも一緒に直すこと",
    ).toBe(true);
  });

  it("ボタンの綴りを写していない", () => {
    const copied = sources()
      .filter((file) => file !== SOURCE)
      .filter((file) => readFileSync(file, "utf8").includes("再表示"))
      .map((file) => relative(REPO_ROOT, file));

    expect(
      copied,
      [
        "ボタンの綴りを写している。**ボタンを改名すると、写した側だけが**",
        "**存在しないボタンを名指しする**（型でも lint でもテストでも赤くならない）。",
        "`RETRY_LABEL`（`shared/ui/error-fallback/ErrorFallbackBody.tsx`）から組むこと。",
        ...copied,
      ].join("\n"),
    ).toEqual([]);
  });
});
