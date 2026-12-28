import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const SELECT_ACTION = 'type: "node_selected"';

const OWNER = "src/entities/file-tree/model/provider.tsx";

// `node_selected` の型の宣言と、reducer の `case` である。action を dispatch しない。
const DECLARATIONS = [
  "src/entities/file-tree/model/types.ts",
  "src/entities/file-tree/model/reducer.ts",
];

const SELF = "src/__tests__/kifuOpenTarget.test.ts";

describe("選択を動かす関数", () => {
  it("`node_selected` を撃つのは provider の selectNode だけ", () => {
    const files = tsFiles(SRC);
    expect(files.length, "src を1ファイルも歩けていない").toBeGreaterThan(100);

    const dispatchers: string[] = [];
    let ownerCount = 0;
    let sawDeclaration = false;

    for (const file of files) {
      const name = relative(REPO_ROOT, file);
      if (name === SELF) continue;
      if (DECLARATIONS.includes(name)) {
        sawDeclaration ||= readFileSync(file, "utf8").includes("node_selected");
        continue;
      }

      const hits = readFileSync(file, "utf8").split(SELECT_ACTION).length - 1;
      if (hits === 0) continue;
      if (name === OWNER) {
        ownerCount = hits;
        continue;
      }
      dispatchers.push(`${name}（${hits}箇所）`);
    }

    expect(
      sawDeclaration,
      `${DECLARATIONS.join(" / ")} に node_selected が無い。綴りが変わった`,
    ).toBe(true);
    expect(
      ownerCount,
      ownerCount === 0
        ? `${OWNER} に ${SELECT_ACTION} が無い。selectNode の中身か綴りが変わった`
        : `${OWNER} が ${SELECT_ACTION} を ${ownerCount} 箇所で撃っている。selectNode 1箇所に寄せること`,
    ).toBe(1);
    expect(
      dispatchers,
      [
        `${SELECT_ACTION} を ${OWNER} の selectNode 以外から撃っている。`,
        "選択だけが動いて「盤が映すべき棋譜」が置き去りになり、飛行中の読み出しが",
        "そのまま盤に載る（#223）。selectNode を呼ぶこと。",
        ...dispatchers,
      ].join("\n"),
    ).toEqual([]);
  });
});
