import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";
import * as sass from "sass";
import { describe, expect, it } from "vitest";
import { SRC, scssFiles } from "@/__tests__/walk";

// Sass の `compile` は、Vite のエイリアス（`@/`）を解決しない。
const importer = {
  findFileUrl(url: string): URL | null {
    return url.startsWith("@/") ? pathToFileURL(join(SRC, url.slice(2))) : null;
  },
};

function compile(path: string): string {
  return sass.compile(join(SRC, path), { importers: [importer] }).css;
}

function splitTopLevel(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (depth === 0 && separator.test(char)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function lastCompound(selector: string): string {
  const parts = splitTopLevel(selector, /[\s>+~]/);
  return parts[parts.length - 1] ?? "";
}

// CSS では、`::after`、`::before`、`::first-line`、`::first-letter` を、コロン1つでも記載できる。
const PSEUDO_ELEMENT = /::|:(?:after|before|first-line|first-letter)\b/;

type Declaration = { selector: string; prop: string; value: string; unconditional: boolean };

function declarationsFor(css: string, target: string): Declaration[] {
  const pattern = new RegExp(`${target.replace(/\./g, "\\.")}\\b`);
  const found: Declaration[] = [];
  postcss.parse(css).walkRules((rule) => {
    const matches = rule.selectors.some((selector) => {
      const compound = lastCompound(selector);
      return !PSEUDO_ELEMENT.test(compound) && pattern.test(compound);
    });
    if (!matches) return;
    rule.walkDecls((declaration) => {
      found.push({
        selector: rule.selector,
        prop: declaration.prop,
        value: declaration.value,
        unconditional: rule.parent?.type === "root",
      });
    });
  });
  return found;
}

const EDGES = ["top", "right", "bottom", "left"] as const;
type Edge = (typeof EDGES)[number];

function expandInset(value: string): Partial<Record<Edge, string>> {
  const [a, b = a, c = a, d = b] = value.split(/\s+/);
  return { top: a, right: b, bottom: c, left: d };
}

// CSS の論理プロパティと辺の対応は、`writing-mode` が `horizontal-tb` で、`direction` が `ltr` の場合の対応である。
// このアプリは、どちらも変更していない。
const LOGICAL: Record<string, (value: string) => Partial<Record<Edge, string>>> = {
  "inset-block": (value) => {
    const [a, b = a] = value.split(/\s+/);
    return { top: a, bottom: b };
  },
  "inset-inline": (value) => {
    const [a, b = a] = value.split(/\s+/);
    return { left: a, right: b };
  },
  "inset-block-start": (value) => ({ top: value }),
  "inset-block-end": (value) => ({ bottom: value }),
  "inset-inline-start": (value) => ({ left: value }),
  "inset-inline-end": (value) => ({ right: value }),
};

const EDGE_SHAPED = /^(inset|top|right|bottom|left)(-|$)/;

type EdgeSetting = { selector: string; edge: Edge; value: string };

function edgeSettings(declarations: Declaration[]): {
  settings: EdgeSetting[];
  unknown: string[];
} {
  const settings: EdgeSetting[] = [];
  const unknown: string[] = [];

  for (const { selector, prop, value } of declarations) {
    const expanded =
      prop === "inset"
        ? expandInset(value)
        : (LOGICAL[prop]?.(value) ??
          (EDGES.some((edge) => edge === prop) ? { [prop as Edge]: value } : undefined));

    if (expanded) {
      for (const edge of EDGES) {
        const set = expanded[edge];
        if (set !== undefined) settings.push({ selector, edge, value: set });
      }
    } else if (EDGE_SHAPED.test(prop)) {
      unknown.push(`${selector} { ${prop}: ${value} }`);
    }
  }
  return { settings, unknown };
}

function isBounded(value: string): boolean {
  const text = value.trim();
  if (/^(100%|auto|0)$/.test(text)) return true;

  const call = /^(min|clamp)\((.*)\)$/s.exec(text);
  if (!call) return false;

  const args = splitTopLevel(call[2] ?? "", /,/).map((arg) => arg.trim());
  if (call[1] === "min") return args.includes("100%");
  // CSS の `clamp(a, b, c)` は `max(a, min(b, c))` と同じ値なので、`a` が `100%` を超えると `c` は上限にならない。
  return args.length === 3 && args[2] === "100%" && /^0[a-z%]*$/.test(args[0] ?? "");
}

const VIEWPORT_UNIT = /(?<![\w.])[\d.]+(?:d|s|l)?v(?:h|w|i|b|min|max)\b/;
const FORCING_HEIGHT = new Set(["height", "min-height", "block-size", "min-block-size"]);

const MIN_FEATURE_SCSS_FILES = 30;

function scssUnder(directory: string): string[] {
  return scssFiles(join(SRC, directory)).map((file) => relative(SRC, file));
}

function unboundedIn(label: string, css: string): string[] {
  const found: string[] = [];
  {
    postcss.parse(css).walkRules((rule) => {
      const heights = rule.nodes.filter(
        (node): node is postcss.Declaration =>
          node.type === "decl" && /^(min-|max-)?(height|block-size)$/.test(node.prop),
      );
      const forcing = heights.filter(
        (declaration) =>
          FORCING_HEIGHT.has(declaration.prop) && VIEWPORT_UNIT.test(declaration.value),
      );
      if (forcing.length === 0) return;

      // CSS は、`max-height` より `min-height` を優先する（CSS 2.1 の 10.7 節）。
      const forcedFromBelow = forcing.some((declaration) => declaration.prop.startsWith("min-"));
      const bounded =
        !forcedFromBelow &&
        heights.some(
          (declaration) =>
            /^(max-)?(height|block-size)$/.test(declaration.prop) && isBounded(declaration.value),
        );
      if (bounded) return;

      for (const declaration of forcing) {
        found.push(`${label}  ${rule.selector} { ${declaration.prop}: ${declaration.value} }`);
      }
    });
  }
  return found;
}

function unboundedForcedHeights(paths: string[]): string[] {
  return paths.flatMap((path) => unboundedIn(path, compile(path)));
}

const modalCss = compile("shared/ui/Modal.scss");
const titlebarCss = compile("shared/ui/TitleBar.scss");
const noticeLayerCss = compile("shared/ui/notification/NotificationLayer.scss");

function zIndexOf(css: string, selector: string): number | null {
  const values = declarationsFor(css, selector)
    .filter(({ prop }) => prop === "z-index")
    .map(({ value }) => Number(value.trim()));
  if (values.length !== 1 || Number.isNaN(values[0])) return null;
  return values[0];
}

describe("モーダルの overlay とタイトルバー", () => {
  const titlebarHeights = declarationsFor(titlebarCss, ".titlebar")
    .filter(({ prop }) => prop === "height")
    .map(({ value }) => value);

  const overlay = edgeSettings(declarationsFor(modalCss, ".modal__overlay"));
  const cardDeclarations = declarationsFor(modalCss, ".modal__card");

  it("タイトルバーの高さが1つに決まっている", () => {
    expect(
      [...new Set(titlebarHeights)],
      "帯の高さが規則によって違うと、overlay の上端をどれに合わせるべきか決まらない",
    ).toHaveLength(1);
  });

  it("overlay の辺の指定が、この検査の知っている書き方だけでできている", () => {
    expect(
      overlay.unknown,
      [
        "辺を決めうるのに、この検査が辺へ展開できないプロパティがある。",
        "見落として緑になるのを避けるため落としている。",
        "展開規則を足すか、既知の書き方に戻すこと。",
      ].join("\n"),
    ).toEqual([]);
  });

  it("overlay の上端がタイトルバーの高さと一致する", () => {
    const tops = overlay.settings.filter(({ edge }) => edge === "top");

    expect(tops, "上端を決める宣言が1つも無い。overlay が帯を覆う").not.toHaveLength(0);
    expect(
      tops.map(({ selector, value }) => `${selector} { top: ${value} }`),
      [
        "overlay はタイトルバーの帯を空けて描く。ここがずれると、",
        "小さければ帯を覆ってウィンドウが動かせなくなり、",
        "大きければ帯の下に何も描かれない隙間ができる。",
        "両方が同じトークン（$titlebar-height）を見ているか確認すること。",
        `帯の高さ: ${titlebarHeights[0]}`,
      ].join("\n"),
    ).toEqual(tops.map(({ selector }) => `${selector} { top: ${titlebarHeights[0]} }`));
  });

  it("overlay が上端以外の三辺を画面端に張っている", () => {
    const others = overlay.settings.filter(({ edge }) => edge !== "top");

    expect(
      others.filter(({ value }) => value !== "0"),
      "上端だけを足して他の辺を落とすと、overlay が内容の大きさに縮む",
    ).toEqual([]);
    expect(
      [...new Set(others.map(({ edge }) => edge))].sort(),
      "三辺のうち指定が欠けているものがある",
    ).toEqual(["bottom", "left", "right"]);
  });

  it("カード自身が高さの上限を持っている", () => {
    const base = cardDeclarations.filter(
      ({ selector, prop, unconditional }) =>
        selector === ".modal__card" && prop === "max-height" && unconditional,
    );

    expect(
      base.filter(({ value }) => isBounded(value)),
      [
        "`.modal__card` そのものに `max-height` の上限が無い。",
        "size ごとの規則に任せると、上限を書かない size が1つ増えた時点で破れる。",
      ].join("\n"),
    ).not.toHaveLength(0);
  });

  it("画面全体の表示では、大きさごとの高さの上限を使用しない", () => {
    const page = cardDeclarations.filter(
      ({ selector, prop }) =>
        selector === ".modal--page .modal__card" && /^(max-)?height$/.test(prop),
    );

    expect(page.map(({ prop, value }) => `${prop}: ${value}`).sort()).toEqual([
      "height: 100%",
      "max-height: 100%",
    ]);
  });

  it("カードの高さ指定が必ず overlay の内容ボックスで頭打ちになる", () => {
    const unbounded = cardDeclarations
      .filter(({ prop }) => /^(min-|max-)?height$/.test(prop))
      .filter(({ value }) => !isBounded(value));

    expect(
      unbounded.map(({ selector, prop, value }) => `${selector} { ${prop}: ${value} }`),
      [
        "カードの高さは overlay の内容ボックス（100%）で頭打ちにすること。",
        "`vh` だけで書くと overlay がタイトルバーの分だけ低いことを無視して、",
        "カードが上へはみ出して帯を覆い、下へはみ出して画面外に出る。",
        "`100%` / `auto` / `0`、`100%` を引数に持つ `min()`、",
        "第1引数がゼロで第3引数が `100%` の `clamp()` が上限として効く。",
        "`clamp()` の下限が非ゼロだとカードを超えうるので、`min(…, 100%)` に書き換えること。",
        "`max(…, 100%)` や `calc(100% + …)`、`none` は上限にならない。",
      ].join("\n"),
    ).toEqual([]);
  });

  it("モーダルの中身がビューポート基準で高さを決めていない", () => {
    const files = scssUnder("features");
    expect(files.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_FEATURE_SCSS_FILES);
    expect(
      unboundedForcedHeights(files),
      [
        "モーダルの中身の高さは、ビューポートでなくカードを基準にすること。",
        "`height` / `min-height` を `vh` で決めるなら、同じ規則に",
        "`max-height: 100%` のようなカードに対する頭打ちを添える。",
        "`max-height` だけを `vh` で書くのは要素を大きくしないので対象外。",
      ].join("\n"),
    ).toEqual([]);
  });
});

describe("通知の層とモーダルの重なり", () => {
  const layer = zIndexOf(noticeLayerCss, ".notice-layer");
  const overlay = zIndexOf(modalCss, ".modal__overlay");

  it("どちらも数に解ける z-index を1つだけ持っている", () => {
    expect(layer, "`.notice-layer` の z-index が1つに決まらない").not.toBeNull();
    expect(overlay, "`.modal__overlay` の z-index が1つに決まらない").not.toBeNull();
  });

  it("通知がモーダルの overlay より上にある", () => {
    expect(
      layer! > overlay!,
      [
        `通知の層 ${layer} がモーダルの overlay ${overlay} より上に無い。`,
        "下にすると、モーダルを開いている間に出た失敗が overlay にぼかされて読めず、",
        "その動作を押したつもりのクリックが overlay に当たってモーダルごと閉じる。",
        "重なりの順は `src/index.scss` の $z-notification / $z-modal。片方だけ直値に戻さないこと。",
      ].join("\n"),
    ).toBe(true);
  });

  it("層そのものはクリックを通す", () => {
    const values = declarationsFor(noticeLayerCss, ".notice-layer")
      .filter(({ prop }) => prop === "pointer-events")
      .map(({ value }) => value.trim());

    expect(
      values,
      [
        "`.notice-layer` が `pointer-events: none` を持っていない。",
        "モーダルより上に置いてあるので、この層がクリックを受けると",
        "通知が1つも出ていなくてもアプリ全体が操作できなくなる。",
      ].join("\n"),
    ).toEqual(["none"]);
  });
});

describe("検査の判定", () => {
  const boundedCases: [string, boolean][] = [
    ["100%", true],
    ["auto", true],
    ["min(88vh, 100%)", true],
    ["min(100%, 88vh)", true],
    ["min(88vh, 100%, 700px)", true],
    ["clamp(0px, 88vh, 100%)", true],
    ["clamp(0vh, 88vh, 100%)", true],
    ["min(80vh, 700px)", false],
    ["clamp(32rem, 78vh, 100%)", false],
    ["max(92vh, 100%)", false],
    ["calc(100% + 6rem)", false],
    ["none", false],
    ["92vh", false],
  ];

  for (const [value, expected] of boundedCases) {
    it(`\`${value}\` を${expected ? "上限として認める" : "上限と認めない"}`, () => {
      expect(isBounded(value)).toBe(expected);
    });
  }

  const heightCases: [string, string, boolean][] = [
    ["viewport 基準の height に頭打ちがある", ".a { height: 78vh; max-height: 100%; }", false],
    ["頭打ちが無い", ".a { height: 78vh; }", true],
    ["min-height が viewport 基準", ".a { min-height: 60vh; max-height: 100%; }", true],
    ["後から height: auto で上書きすれば強制されない", ".a { height: 78vh; height: auto; }", false],
    ["min-height: 0 は上限にならない", ".a { height: 78vh; min-height: 0; }", true],
    ["max-height だけが viewport 基準", ".a { max-height: 34vh; }", false],
    ["vh 以外の viewport 単位", ".a { height: 70vmin; }", true],
    ["論理プロパティの高さ", ".a { block-size: 78vh; }", true],
    ["論理プロパティの頭打ち", ".a { block-size: 78vh; max-block-size: 100%; }", false],
    ["at-rule の内側でも見る", "@media (min-height: 1px) { .a { height: 78vh; } }", true],
  ];

  for (const [name, css, violates] of heightCases) {
    it(`${name}`, () => {
      expect(unboundedIn("case", css)).toHaveLength(violates ? 1 : 0);
    });
  }

  it("inset の短縮形を辺に展開する", () => {
    const { settings } = edgeSettings([
      { selector: ".a", prop: "inset", value: "2.6rem 0 0", unconditional: true },
    ]);
    expect(settings.map(({ edge, value }) => `${edge}:${value}`)).toEqual([
      "top:2.6rem",
      "right:0",
      "bottom:0",
      "left:0",
    ]);
  });

  it("論理プロパティを物理の辺に展開する", () => {
    const { settings } = edgeSettings([
      { selector: ".a", prop: "inset-block", value: "0", unconditional: true },
    ]);
    expect(settings.map(({ edge, value }) => `${edge}:${value}`)).toEqual(["top:0", "bottom:0"]);
  });

  it("辺を決めうるのに展開できないプロパティは通さない", () => {
    const { unknown } = edgeSettings([
      { selector: ".a", prop: "inset-area", value: "top", unconditional: true },
    ]);
    expect(unknown).toHaveLength(1);
  });

  it("結合子で切るとき、関数擬似クラスの引数リストを壊さない", () => {
    expect(lastCompound(":is(.modal__overlay, .other)")).toBe(":is(.modal__overlay, .other)");
    expect(lastCompound(".modal--dark .modal__overlay")).toBe(".modal__overlay");
  });

  it("疑似要素の規則を本体の宣言として数えない", () => {
    expect(declarationsFor(".a::after { top: 0 }", ".a")).toEqual([]);
    expect(declarationsFor(".a:after { top: 0 }", ".a")).toEqual([]);
    expect(declarationsFor(".a { top: 0 }", ".a")).toHaveLength(1);
  });

  it("at-rule の内側の宣言を無条件と数えない", () => {
    expect(
      declarationsFor("@media (min-height: 1px) { .a { max-height: 100% } }", ".a")[0]
        ?.unconditional,
    ).toBe(false);
    expect(declarationsFor(".a { max-height: 100% }", ".a")[0]?.unconditional).toBe(true);
  });
});
