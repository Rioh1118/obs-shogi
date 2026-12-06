import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./walk";
import { codeOf } from "./sourceText";

/**
 * 解析の断り（`model/refusals.ts`）を、**表とテストの両方に繋ぐ**。
 *
 * 断りを1本足したときに `docs/state-transitions/analysis.md` の ※15 へ通し忘れる形は、
 * 人の目では止まらない——doc が散文の言い換えで分岐を指していると、突き合わせる鍵が無い。
 * **定数名を鍵にする。**
 *
 * 見るのは2つ。
 *
 * - **※15 に名前が出ているか**——分岐が増えたのに表が5件のまま、を止める
 * - **テストがその文言を見ているか**——出ない断りを足したのに誰も踏まない、を止める
 *
 * どちらも「その断りが**正しい**か」は見ない。踏む筋があるか、文言が現物と合うかは
 * `provider.test.tsx` の側の仕事。
 *
 * **対象は `refusals.ts` の `export const` 全部**（名前の形も問わない）。末尾や大文字で
 * 選ぶと、そこから外れた名前の1本が黙って義務から外れる。断りでない部品だけを、
 * 下の `PARTS` に**名前で書いて**外す——`PARTS` に足すのは「断りではない」と言い切れる
 * ときだけで、それが唯一の逃げ道。
 */
const REFUSALS = "src/entities/analysis/model/refusals.ts";
const NOTES = "docs/state-transitions/analysis.md";
const TESTS = "src/entities/analysis/model/__tests__/provider.test.tsx";

const NAMES = /export const ([A-Za-z_$][\w$]*)\b/g;

/** 断りではない部品。**足すならここに書く**——書かなければ表とテストを要求される */
const PARTS = new Set([
  /** 断りそのものではなく、`EngineNotReadyReason` から断りへの対応表 */
  "NOT_READY_REFUSALS",
  /** 断りではなく、断りから帯の動作を選ぶ述語 */
  "refusalNeedsRestart",
]);

/**
 * ※15 の節だけを切り出す。他の注や表のセルに名前が1度出ただけで通るのを止める。
 *
 * **行頭の `※15` を探す**——イベントの表のセルにも `※15` の参照が出るので、
 * 素朴な `indexOf` はそちらに当たる。
 */
const noteFifteen = (body: string) => {
  const start = body.search(/^※15 /m);
  if (start === -1) return "";
  const rest = body.slice(start + 4);
  const end = rest.search(/^## |^※/m);
  return end === -1 ? rest : rest.slice(0, end);
};

const read = (rel: string) => readFileSync(join(REPO_ROOT, rel), "utf8");

/**
 * `import { ... } from "../refusals";` の中身を落とす。
 * **コメントは `codeOf` が落とす**——「まだ踏めない」と1行書けば通る形を残さない。
 */
const withoutImports = (body: string) => body.replace(/import \{[\s\S]*?\} from "[^"]*";/g, "");

const refusalNames = () =>
  [...codeOf(read(REFUSALS)).matchAll(NAMES)].map((m) => m[1]).filter((name) => !PARTS.has(name));

describe("解析の断り", () => {
  // 対象が0件になって「何も見ていないのに緑」になる形を止める
  test("断りを拾えている", () => {
    expect(refusalNames().length).toBeGreaterThan(3);
  });

  test.each(refusalNames())("%s が ※15 に載っている", (name) => {
    expect(
      noteFifteen(read(NOTES)).includes(name),
      `${NOTES} の ※15 に \`${name}\` の分岐が無い。断りを1本足したら、表にも分岐を足すこと`,
    ).toBe(true);
  });

  test.each(refusalNames())("%s を踏むテストがある", (name) => {
    // **import しただけでは通さない。** 断りを読み込む行を落としてから探す。
    //
    // **否定の当たりを数に入れない。** 綴りが在るかだけを見ると、
    // `.not.` を頭に持つ当たり——「その断りが**出ない**こと」をテストする行——が
    // そのまま「踏んでいる」の根拠になる。現に同じ断りに肯定と否定を1本ずつ持つ回が
    // あるので、肯定側を落とす改変が黙って通る。
    //
    // **肯定形の綴りまでは要求しない。** 表で回すテスト
    // （`it.each([["failed", ENGINE_FAILED_MESSAGE]])`）は期待値を変数で渡すので、
    // `.toBe(NAME)` を要求すると正しい形が落ちる。否定だけを引いて、
    // **残りに1度でも出るか**を見る。
    // **matcher を列挙しない。** 列挙すると `.not.toStrictEqual` へ書き換えるだけで
    // 素通りする（実測）。`not` の後ろに何が来ても引く。
    const negated = new RegExp(String.raw`\.not\.\w+\(\s*${name}\b`, "g");
    const body = withoutImports(codeOf(read(TESTS))).replace(negated, "");

    expect(
      body.includes(name),
      `${TESTS} で \`${name}\` に触れているのが \`.not.toBe\` だけ。` +
        "踏む筋が無い断りなら、定数ごと落とすこと",
    ).toBe(true);
  });
});

describe("エンジンが使えない理由への対応", () => {
  test("対応表の値は、登録済みの断りだけ", () => {
    const code = codeOf(read(REFUSALS));
    const table = /NOT_READY_REFUSALS[^=]*=\s*\{([\s\S]*?)\};/.exec(code);

    expect(table, `${REFUSALS}: \`NOT_READY_REFUSALS\` が見つからない`).not.toBeNull();

    // **文字列リテラルを直に置かない。** 置くと、その1本が ※15 にもテストにも
    // 通らないまま増える（対応表は `PARTS` に入っているので、こちらは素通りする）。
    expect(/:\s*["`']/.test(table![1]), `${REFUSALS}: 対応表に文言を直に書いている`).toBe(false);

    const values = [...table![1].matchAll(/:\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
    expect(values.length, `${REFUSALS}: 対応表が空`).toBeGreaterThan(0);
    expect(values.filter((v) => !refusalNames().includes(v))).toEqual([]);
  });
});
