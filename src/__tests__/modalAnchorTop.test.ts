import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";
import * as sass from "sass";
import { describe, expect, it } from "vitest";
import { SRC } from "@/__tests__/walk";

// Sass の `compile` は、Vite のエイリアス（`@/`）を解決しない。
const importer = {
  findFileUrl(url: string): URL | null {
    return url.startsWith("@/") ? pathToFileURL(join(SRC, url.slice(2))) : null;
  },
};

type Declaration = { selector: string; prop: string; value: string; media: string | null };

function declarations(path: string): Declaration[] {
  const css = sass.compile(join(SRC, path), { importers: [importer] }).css;
  const found: Declaration[] = [];
  postcss.parse(css).walkDecls((decl) => {
    const rule = decl.parent;
    if (rule?.type !== "rule") return;
    const parent = rule.parent;
    found.push({
      selector: (rule as postcss.Rule).selector,
      prop: decl.prop,
      value: decl.value,
      media: parent?.type === "atrule" ? (parent as postcss.AtRule).params : null,
    });
  });
  return found;
}

function valueOf(decls: Declaration[], selector: string, prop: string, media: string | null) {
  return decls
    .filter((d) => d.selector === selector && d.prop === prop && d.media === media)
    .map((d) => d.value);
}

const modal = declarations("shared/ui/Modal.scss");

describe("上端を止めるモーダル", () => {
  it("ウィンドウの上に寄せて、上端の余白を固定する", () => {
    expect(
      valueOf(modal, ".modal--anchor-top .modal__overlay", "align-items", null),
      "上に寄せないと、上下の中央に戻り、中身の高さが変わるたびに上端が動く",
    ).toEqual(["flex-start"]);
    expect(valueOf(modal, ".modal--anchor-top .modal__overlay", "padding-top", null)).toHaveLength(
      1,
    );
  });

  it("ウィンドウが低いか細いときも、高さを中身に合わせる", () => {
    const narrow = modal.find(
      (d) =>
        d.selector === ".modal--anchor-top .modal__card" && d.media !== null && d.prop === "height",
    );
    expect(narrow, "高さをいっぱいにすると、結果が少ないときに空の領域が盤を覆う").toMatchObject({
      prop: "height",
      value: "auto",
    });
  });
});
