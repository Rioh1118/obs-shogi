import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";
import * as sass from "sass";
import { describe, expect, it } from "vitest";
import { SRC } from "@/__tests__/walk";

/**
 * 上端を止めるモーダル（`anchor="top"`）の上端と、中身の高さの上限が同じ値から出ていることの検査。
 *
 * 上端は「高さが `--modal-height-cap` のときに上下の中央へ来る位置」で決まる。中身の上限が
 * 別の値を見ると、最も高いときにモーダルが今の位置からずれ、上限が大きければ下端が overlay の外へ出る。
 * 位置そのものは DOM のレイアウトが要るので、ここでは値のつながりだけを見る。
 */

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

const CAP = "--modal-height-cap";
const modal = declarations("shared/ui/Modal.scss");
const fileSearch = declarations("features/file-search/ui/FileSearchModal.scss");

describe("上端を止めるモーダル", () => {
  it("上端の位置が、overlay の高さと上限の差の半分から出ている", () => {
    expect(
      valueOf(modal, ".modal--anchor-top .modal__card", "margin-top", null),
      `上端は \`var(${CAP})\` から出すこと。別の値を見ると、最も高いときの位置が上下の中央からずれる`,
    ).toEqual([`max(0%, (100cqh - var(${CAP}, 100cqh)) / 2)`]);
    expect(
      valueOf(modal, ".modal--anchor-top .modal__overlay", "align-items", null),
      "上に寄せないと、上下の中央に戻り、中身の高さが変わるたびに上端が動く",
    ).toEqual(["flex-start"]);
    expect(
      valueOf(modal, ".modal--anchor-top .modal__overlay", "container-type", null),
      "`100cqh` は overlay を高さの問い合わせの容器にしないと、別の容器かビューポートを見る",
    ).toEqual(["size"]);
  });

  it("ウィンドウが低いか細いときは、上端を下げずに高さいっぱいに置く", () => {
    const narrow = modal.find(
      (d) => d.selector === ".modal--anchor-top .modal__card" && d.media !== null,
    );
    expect(
      narrow,
      "高さいっぱいのカードに上の余白が付くと、下端が overlay の外へ出る",
    ).toMatchObject({ prop: "margin-top", value: "0" });
  });

  it("棋譜検索の中身の上限が、上端を決める上限と同じ値を見ている", () => {
    expect(valueOf(fileSearch, ".file-search-modal", CAP, null)).toHaveLength(1);
    expect(
      valueOf(fileSearch, ".file-search", "max-height", null),
      `中身の上限を \`${CAP}\` と別に書くと、最も高いときにモーダルが上下の中央からずれる`,
    ).toEqual([`var(${CAP})`]);
  });
});
