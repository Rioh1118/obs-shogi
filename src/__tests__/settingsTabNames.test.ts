import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";

import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const OPEN_MODAL = /openModal\(\s*"settings"\s*,\s*(\{[\s\S]*?\})\s*\)/g;
const UPDATE_PARAMS = /updateParams\(\s*(\{[\s\S]*?\})\s*[,)]/g;
const TAB_IN_ARG = /\btab:\s*"([^"]*)"/;

function tabOf(arg: string, requireModal: boolean): string | null {
  if (requireModal && !/\bmodal:\s*"settings"/.test(arg)) return null;
  return arg.match(TAB_IN_ARG)?.[1] ?? null;
}

const tabKeys = (): string[] => {
  const body = readFileSync(join(SRC, "features/settings/model/tabs.ts"), "utf8");
  return [...body.matchAll(/key:\s*"([^"]+)"/g)].map((m) => m[1]);
};

describe("設定モーダルのタブ名", () => {
  test("タブの一覧を読めている", () => {
    expect(tabKeys()).toContain("engine");
  });

  test("設定を開く関数が1つに寄っている", () => {
    const body = readFileSync(join(SRC, "features/settings/model/useOpenSettings.ts"), "utf8");

    expect(body).toContain('openModal("settings"');
  });

  test("渡しているタブ名は実在する", () => {
    const keys = tabKeys();
    const files = tsFiles(SRC, { includeTests: false });
    expect(files.length, "`src/` のファイルを読めていない").toBeGreaterThan(300);

    const offenders = files
      .map((path) => relative(REPO_ROOT, path))
      .flatMap((rel) => {
        const code = codeOf(readFileSync(join(REPO_ROOT, rel), "utf8"));
        return [
          ...[...code.matchAll(OPEN_MODAL)].map((m) => tabOf(m[1], false)),
          ...[...code.matchAll(UPDATE_PARAMS)].map((m) => tabOf(m[1], true)),
        ]
          .filter((name): name is string => name !== null && !keys.includes(name))
          .map((name) => `${rel}: ${name}`);
      })
      .sort();

    expect(offenders, `実在するのは ${keys.join(" / ")}`).toEqual([]);
  });
});
