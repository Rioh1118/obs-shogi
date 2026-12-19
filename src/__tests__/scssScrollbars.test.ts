import { readFileSync } from "node:fs";
import { relative } from "node:path";
import scss from "postcss-scss";
import { describe, expect, it } from "vitest";
import { SRC, scssFiles } from "@/__tests__/walk";

/**
 * スクロールバーを戻してよい箱を、ここに並べたファイルだけに留める。
 *
 * スクロールバーを出さないのは意匠（`design-system/design_system/principles.md`）。`global.scss` が
 * 全要素から消し、送る一覧の続きは下端を薄くして示す（`index.scss` の `scroll-more`）。
 * 戻してよいのは、続きの手掛かりがほかに無い所だけ（`index.scss` の `thin-scrollbar`）。
 */
const MAY_SHOW_SCROLLBAR = new Set([
  // 長い中身を送るモーダル
  "shared/ui/Modal.scss",
  "features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel.scss",
  "features/create-file/ui/SfenKifuCreateModal.scss",
  "features/study-positions-manager/ui/PositionDetail.scss",
  // モーダルの本文の中に入れ子で置く詳細のログ
  "entities/file-tree/ui/FsErrorView.scss",
  // 作業画面の外の、入りきらない歓迎画面
  "pages/AppLayout.scss",
]);

/** 消す側（`global.scss`）と、戻す mixin を持つ側（`index.scss`） */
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
  // WebKit 向けの書き方だけでも戻る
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

/** 判定そのものを固定する。上の検査は現状の SCSS に依存するので、判定を緩めても緑のままになる */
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
