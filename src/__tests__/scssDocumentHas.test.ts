import { readFileSync } from "node:fs";
import { relative } from "node:path";
import scss from "postcss-scss";
import { describe, expect, it } from "vitest";
import { SRC, scssFiles } from "@/__tests__/walk";

/** `body` / `html` / `:root` の `:has()` で、離れた要素の見た目を切り替えない */
const DOCUMENT_HAS = /(?:^|[\s,(>+~])(?:body|html|:root):has\(/;

function documentHasSelectors(css: string): string[] {
  const found: string[] = [];
  scss.parse(css).walkRules((rule) => {
    if (DOCUMENT_HAS.test(rule.selector)) found.push(rule.selector);
  });
  return found;
}

describe("body / html / :root の :has()", () => {
  const files = scssFiles(SRC).map((path) => relative(SRC, path).replace(/\\/g, "/"));

  it("走査が0件になっていない", () => {
    expect(files.length).toBeGreaterThan(60);
  });

  it("body / html / :root の :has() で見た目を切り替える規則が無い", () => {
    const found = files.flatMap((file) =>
      documentHasSelectors(readFileSync(`${SRC}/${file}`, "utf8")).map(
        (selector) => `${file}: ${selector}`,
      ),
    );

    expect(
      found,
      [
        "macOS の WKWebView（macOS 27.2.1 で確認）は、:has() に当たる要素を含む部分木をフォーカスごと外したとき、",
        ":has() の結果が偽に変わっても、それに頼っていた離れた要素のスタイルを計算し直さない。",
        'モーダルはフォーカスを中に閉じ込めるので、body:has([aria-modal="true"]) で薄くした見出しは、閉じても再読み込みまで薄いまま残る。',
        "Playwright の WebKit と最小の HTML では再現しないので、画面の撮影では見つからない。",
        "状態は React から、変える要素そのものの class で渡すこと",
        "（モーダルの間の見出しは `useIsModalOpen` と `.titlebar__slot--behind-modal`）。",
      ].join("\n"),
    ).toEqual([]);
  });
});

describe("検査の判定", () => {
  const cases: [string, boolean][] = [
    ['body:has([aria-modal="true"]) .titlebar__slot { opacity: 0.45 }', true],
    ['.titlebar { body:has([aria-modal="true"]) &__slot { opacity: 0.45 } }', true],
    [":root:has(.x) .y { color: red }", true],
    ["html:has(.x) .y { color: red }", true],
    [".a, body:has(.x) .y { color: red }", true],
    // body / html / :root 以外の要素の :has() は対象に入れていない
    [".sui-field:has(.sui-check) .sui-field__hint { color: red }", false],
    ["&:has(> .a) { color: red }", false],
    // body の :not(:has()) は対象に入れていない
    ["body:not(:has(.titlebar)) .a { color: red }", false],
    [".tbody:has(.x) { color: red }", false],
  ];

  for (const [css, expected] of cases) {
    it(`\`${css}\` を${expected ? "落とす" : "通す"}`, () => {
      expect(documentHasSelectors(css).length > 0).toBe(expected);
    });
  }
});
