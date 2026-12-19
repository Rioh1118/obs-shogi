import { readFileSync } from "node:fs";
import { relative } from "node:path";
import scss from "postcss-scss";
import type { Declaration } from "postcss";
import { describe, expect, it } from "vitest";
import { SRC, scssFiles } from "@/__tests__/walk";

/**
 * 繰り返す動きを、待ちの表示だけに留める。
 *
 * デザインシステムの原則5「動きは操作に応えるときだけ」（`design-system/design_system/DESIGN.md`）。
 * 反復して動いてよいのは待ちの表示だけ（`design-system/design_system/patterns/status-and-feedback.md` の「待ち」）。
 */

/** 待ちの輪の mixin。使う側は `@include` で通すので、繰り返す動きはこの規則の中に1つだけ書かれる */
const WAIT_RING_MIXIN = "wait-ring";

/** mixin の外に書いた待ちの表示: 起動の「読み込み中」の後ろの点 */
const WAIT_INDICATOR_FILES = new Set(["widgets/boot-splash/ui/BootSplash.scss"]);

const ANIMATION = /^(-webkit-)?animation(-iteration-count)?$/;

/** 繰り返す動きの宣言の数。`skipWaitRing` なら待ちの輪の mixin の中を数えない */
function loopingDecls(css: string, skipWaitRing: boolean): number {
  const root = scss.parse(css);
  const inWaitRing = new Set<Declaration>();
  if (skipWaitRing) {
    root.walkAtRules("mixin", (rule) => {
      if (new RegExp(`^${WAIT_RING_MIXIN}\\b`).test(rule.params)) {
        rule.walkDecls((decl) => void inWaitRing.add(decl));
      }
    });
  }
  let count = 0;
  root.walkDecls(ANIMATION, (decl) => {
    if (/\binfinite\b/.test(decl.value) && !inWaitRing.has(decl)) count += 1;
  });
  return count;
}

describe("繰り返す動き", () => {
  const files = scssFiles(SRC).map((path) => relative(SRC, path).replace(/\\/g, "/"));
  const read = (file: string) => readFileSync(`${SRC}/${file}`, "utf8");

  it("走査が0件になっていない", () => {
    expect(files.length).toBeGreaterThan(60);
  });

  it("待ちの表示の外で、繰り返す動きを書かない", () => {
    const found = files
      .filter((file) => !WAIT_INDICATOR_FILES.has(file))
      .filter((file) => loopingDecls(read(file), true) > 0);

    expect(found, "検討中などの状態は、点滅でなく語と進む経過時間で示す").toEqual([]);
  });

  it("許している待ちの表示は、いまも繰り返す動きを持つ", () => {
    const stale = [...WAIT_INDICATOR_FILES].filter((file) => loopingDecls(read(file), false) === 0);
    const ringLoops =
      loopingDecls(read("index.scss"), false) - loopingDecls(read("index.scss"), true);

    expect(stale, "繰り返さなくなったファイルは一覧から外す").toEqual([]);
    expect(
      ringLoops,
      `\`@mixin ${WAIT_RING_MIXIN}\` が見つからないか、繰り返していない`,
    ).toBeGreaterThan(0);
  });

  it.each([
    [".a { animation: pulse 2s infinite; }", 1],
    [".a { animation-name: pulse; animation-iteration-count: infinite; }", 1],
    [".a { -webkit-animation: pulse 2s infinite; }", 1],
    [".a { animation: pop 120ms ease-out; }", 0],
    ["@mixin wait-ring($s) { animation: spin 1s linear infinite; }", 0],
    ["@mixin pulse { animation: p 2s infinite; }", 1],
  ])("%s の繰り返す動きは %i 件", (css, expected) => {
    expect(loopingDecls(css, true)).toBe(expected);
  });
});
