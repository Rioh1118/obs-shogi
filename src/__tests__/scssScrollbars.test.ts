import { readFileSync } from "node:fs";
import { relative } from "node:path";
import scss from "postcss-scss";
import { describe, expect, it } from "vitest";
import { SRC, scssFiles } from "@/__tests__/walk";

const MAY_SHOW_SCROLLBAR = new Set([
  // 内容が長い場合にスクロールするモーダルである。続きがあることを、他の方法で示していない。
  "shared/ui/Modal.scss",
  "features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel.scss",
  "features/create-file/ui/SfenKifuCreateModal.scss",
  "features/study-positions-manager/ui/PositionDetail.scss",
  // モーダルの中でスクロールする、失敗の詳細の領域である。
  "entities/file-tree/ui/FsErrorView.scss",
  // 棋譜を開いていない場合の画面を表示する領域である。
  "pages/AppLayout.scss",
]);

// `global.scss` は全部の要素のスクロールバーを非表示にして、`index.scss` は `thin-scrollbar` を定義する。
const DEFINES_SCROLLBARS = new Set(["app/styles/global.scss", "index.scss"]);

function showsScrollbar(css: string): boolean {
  let shows = false;
  const root = scss.parse(css);
  root.walkAtRules("include", (rule) => {
    if (/(^|\.)thin-scrollbar\b/.test(rule.params)) shows = true;
  });
  root.walkDecls("scrollbar-width", (decl) => {
    if (decl.value.trim() !== "none") shows = true;
  });
  root.walkRules(/::-webkit-scrollbar\b/, (rule) => {
    rule.walkDecls((decl) => {
      if (!(decl.prop === "display" && decl.value.trim() === "none")) shows = true;
    });
  });
  return shows;
}

describe("スクロールバーを戻す箱", () => {
  const files = scssFiles(SRC);

  it("走査が0件になっていない", () => {
    expect(files.length).toBeGreaterThan(60);
  });

  it("並べたファイルの外で、スクロールバーを戻さない", () => {
    const found = files
      .map((path) => relative(SRC, path).replace(/\\/g, "/"))
      .filter((file) => !DEFINES_SCROLLBARS.has(file) && !MAY_SHOW_SCROLLBAR.has(file))
      .filter((file) => showsScrollbar(readFileSync(`${SRC}/${file}`, "utf8")));

    expect(
      found,
      [
        "送る一覧の続きは、スクロールバーでなく下端を薄くして示す（useScrollMore と index.scss の scroll-more）。",
        "続きの手掛かりがほかに無い箱だけは、理由を添えて MAY_SHOW_SCROLLBAR に足す。",
      ].join("\n"),
    ).toEqual([]);
  });

  it("並べたファイルが、まだスクロールバーを戻している", () => {
    const stale = [...MAY_SHOW_SCROLLBAR].filter(
      (file) => !showsScrollbar(readFileSync(`${SRC}/${file}`, "utf8")),
    );
    expect(stale, "戻さなくなったファイルは MAY_SHOW_SCROLLBAR から外す").toEqual([]);
  });
});

describe("判定", () => {
  const cases: [string, string, boolean][] = [
    ["細いスクロールバーの mixin", ".a { @include index.thin-scrollbar; }", true],
    ["書き下ろした細いスクロールバー", ".a { scrollbar-width: thin; }", true],
    ["消すだけ", ".a { scrollbar-width: none; }", false],
    ["WebKit 向けだけで戻す", ".a { &::-webkit-scrollbar { display: block; width: 8px; } }", true],
    ["WebKit 向けに消すだけ", ".a { &::-webkit-scrollbar { display: none; } }", false],
    ["下端を薄くする", ".a { @include index.scroll-more; }", false],
  ];

  for (const [name, css, shows] of cases) {
    it(`${name}を${shows ? "戻すと数える" : "数えない"}`, () => {
      expect(showsScrollbar(css)).toBe(shows);
    });
  }
});
