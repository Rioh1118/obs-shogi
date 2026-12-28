import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { codeOf } from "@/__tests__/sourceText";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";

const HAND_BUILT = /`\$\{[^`]*\}\.\$\{[^`]*\}`/g;

const CREATE_CALLS = ["createNewFile(", "importKifuFile("];

const OWNER = "src/entities/kifu/model/kifu.ts";

const SELF = "src/__tests__/kifuFileNaming.test.ts";

describe("書き込むファイル名を組む関数", () => {
  it("`<名前>.<形式>` を組むのは kifuFileName だけ", () => {
    const files = tsFiles(SRC);
    expect(files.length, "src を1ファイルも歩けていない").toBeGreaterThan(100);

    const handBuilt: string[] = [];
    let creators = 0;
    let ownerCount = 0;

    for (const file of files) {
      const name = relative(REPO_ROOT, file);
      if (name === SELF) continue;

      const code = codeOf(readFileSync(file, "utf8"));
      if (name === OWNER) {
        ownerCount = (code.match(HAND_BUILT) ?? []).length;
        continue;
      }
      if (!CREATE_CALLS.some((call) => code.includes(call))) continue;

      creators += 1;
      const hits = code.match(HAND_BUILT) ?? [];
      if (hits.length > 0) handBuilt.push(`${name}（${hits.join(" / ")}）`);
    }

    expect(creators, "棋譜ファイルを作る呼び出しを1つも見つけていない").toBeGreaterThan(2);
    expect(
      ownerCount,
      `${OWNER} が名前を組んでいない。kifuFileName の中身か綴りが変わった`,
    ).toBeGreaterThan(0);
    expect(
      handBuilt,
      [
        "ファイル名を手で組んでいる。`kifuFileName(name, format)` を通すこと。",
        "通さないと、打った拡張子が二重に付くタブと落ちるタブに分かれ、",
        "`.kif` とだけ打った状態で押せてしまうタブが残る。",
        ...handBuilt,
      ].join("\n"),
    ).toEqual([]);
  });

  it("作る入口はどれも kifuFileName を通る", () => {
    const callers = tsFiles(SRC).filter((file) => {
      const name = relative(REPO_ROOT, file);
      if (name === OWNER || name === SELF) return false;
      return codeOf(readFileSync(file, "utf8")).includes("kifuFileName(");
    });

    expect(
      callers.map((file) => relative(REPO_ROOT, file)).sort(),
      "棋譜を作成するタブが kifuFileName を通っていない",
    ).toEqual([
      "src/entities/kifu/model/__tests__/kifu.test.ts",
      "src/features/create-file/model/useKifuImportDraft.ts",
      "src/features/create-file/ui/SfenKifuCreateModal.tsx",
      "src/features/position-editor/ui/EditorCreateForm.tsx",
    ]);
  });
});
