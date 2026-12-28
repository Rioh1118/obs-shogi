import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, tsFiles } from "@/__tests__/walk";

const ROUTER = join(SRC, "shared", "lib", "router", "useURLParams.ts");

function modalTypes(): string[] {
  const source = readFileSync(ROUTER, "utf8");
  const start = source.indexOf("export type ModalType =");
  expect(start, "ModalType の定義が見つからない。検査が空振りしている").toBeGreaterThan(-1);

  const body = source.slice(start, source.indexOf(";", start));
  return [...body.matchAll(/"([\w-]+)"/g)].map((match) => match[1]);
}

describe("ModalType", () => {
  it("どの値にも、それを読んで描くものがある", () => {
    const types = modalTypes();
    expect(types.length, "ModalType の値を1つも拾えていない").toBeGreaterThan(3);

    const sources = tsFiles(SRC, { includeTests: false })
      .filter((file) => file !== ROUTER)
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");

    const orphans = types.filter((type) => !sources.includes(`=== "${type}"`));

    expect(
      orphans,
      [
        "ModalType にあるのに、params.modal === でそれを読む場所が無い。",
        "openModal でその値へ遷移すると、URL だけ変わって誰も描かない。",
        "描くものを足すか、値を落とすこと。",
        '描いているのに落ちたなら、読む側を params.modal === "<値>" の形に直すこと。',
        ...orphans,
      ].join("\n"),
    ).toEqual([]);
  });
});
