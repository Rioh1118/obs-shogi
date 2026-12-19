import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { commentBlocks, type CommentBlock } from "@/__tests__/commentBlocks";
import { retiredTermsIn } from "@/__tests__/contextTerms";
import {
  RETIRED_DEV_TERMS,
  SHRINKING_DEV_TERMS,
  termsIn,
  withoutMentions,
} from "@/__tests__/devTerms";
import { LITERAL_ONLY_TERMS, METAPHOR } from "@/__tests__/metaphorTerms";
import { REPO_ROOT, rustRoots, SRC, sourceFiles } from "@/__tests__/walk";

/**
 * コメントを第三者が読めること（`CONTRIBUTING.md` の「コメントの書き方」）のうち、
 * 字面で判定できる10個を見る。意味の判定は `/gl-kit:readable-code` の手順が本文を読んで行う。
 *
 * 1. `TODO` と `FIXME` は `TODO(#123)` の形で issue 番号を持つ
 * 2. 説明は要約で始める。強調で始まる塊は要約を持たない
 * 3. 強調は1つの塊に1か所まで。全部を強調すると何も強調されない
 * 4. issue 番号で理由を指さない。読み手は番号から本文を辿れるとは限らない
 * 5. `CONTEXT.md` の「使わない語」を書かない
 * 6. 比喩の語を書かない（`METAPHOR`）
 * 7. 減らしていく語（`SHRINKING_TERMS`）を増やさない
 * 8. 句点の後に半角の空白を置かない（強調を外した跡に残る）
 * 9. 開発の語を訳語に置き換えない（`RETIRED_DEV_TERMS`）。意味の分かれる語（`SHRINKING_DEV_TERMS`）を増やさない
 * 10. TS のコメントに「マッチアーム」を書かない。TS に `match` は無いので、if の分岐か switch の case を指している
 *
 * 1 と 6 と 8 と 10 と 9 の前半は違反0なので `-D` で止める。2〜5 と 7 と 9 の後半は入れた時点で既存があるので件数の上限で止める。
 * **基準を動かしてよい向きは下げる方だけ。** 片付けたら `BASELINE` を下げる。
 *
 * 環境変数 `COMMENT_REPORT` にパスを渡すと、該当の全行を JSON で書き出す。
 * 緑のときは一覧が出ないので、`/tidy-code` の棚卸しはこの出力から範囲の行を拾う。
 */

/** `LITERAL_ONLY_TERMS` の塊の数。下げる方だけに動かす */
const LITERAL_ONLY_BASELINE = { 段: 48, 面: 1, 枠: 13, 印: 1, 台帳: 1, 札: 1 };

/** `SHRINKING_DEV_TERMS` の塊の数。下げる方だけに動かす */
const SHRINKING_DEV_BASELINE: Record<keyof typeof SHRINKING_DEV_TERMS, number> = {
  綴り: 582,
  撃: 106,
  握: 124,
  張る: 106,
  名乗り: 197,
  素通し: 45,
  手放す: 24,
  箱: 61,
};

const BASELINE = {
  docStartsWithEmphasis: 243,
  manyEmphases: 720,
  issueReference: 0,
  retiredTerm: 0,
  shrinkingTerm: 111,
};

/**
 * 走査が壊れて0件になったことを「違反が無い」と読ませないための下限。
 * 実測より大きく下に置く。最も大きい1ディレクトリを消しても越えないこと
 */
const MIN_FILES = 300;
const MIN_BLOCKS = 4000;
const MIN_DOC_BLOCKS = 2000;

const ROOTS = [SRC, ...rustRoots(), join(REPO_ROOT, "src-tauri", "tests")];

/** 語そのものをバッククォートで指す説明と、形を示す `#N` は違反ではない */
const UNNUMBERED_TODO = /(?<!`)\b(?:TODO|FIXME)\b(?!\(#(?:\d+|N)\))/;
const NUMBERED_TODO = /\bTODO\(#\d+\)/g;
const ISSUE_NUMBER = /(?<![\w/#&])#\d{2,4}\b/;
const EMPHASIS = /\*\*[^*]+?\*\*/g;
const SPACE_AFTER_PERIOD = /。 +\S/;

/**
 * コメントから減らしていく語。いまは数が多くて一度に替えられないので、件数の上限で止めて
 * 範囲ごとの整理で下げる。0 になったら `CONTEXT.md` の「使わない語」へ移して `-D` にする。
 *
 * 「解析」は棋譜解析のために取っておく語で、エンジンに読ませ続ける機能は「検討」と書く
 * （`CONTEXT.md`）。「棋譜解析」と書いた箇所は数えない
 */
const SHRINKING_TERMS = ["解析"];

/** 減らしていく語を含むか。正しい使い方の「棋譜解析」は除いてから見る */
function hasShrinkingTerm(text: string): boolean {
  const rest = text.split("棋譜解析").join("");
  return SHRINKING_TERMS.some((term) => rest.includes(term));
}

/** 塊が持つ強調の数 */
function emphasisCount(text: string): number {
  return text.match(EMPHASIS)?.length ?? 0;
}

/** `TODO(#N)` は番号の正しい使い方なので、番号の走査の前に落とす */
function hasIssueReference(text: string): boolean {
  return ISSUE_NUMBER.test(text.replace(NUMBERED_TODO, ""));
}

/** `path:行  本文の先頭` の形にする。赤の一覧からそのまま飛べるように */
function report(name: string, block: CommentBlock): string {
  return `${name}:${block.line}  ${block.text.replace(/\n/g, " ").slice(0, 60)}`;
}

function scan(terms: string[]) {
  const found = {
    unnumberedTodo: [] as string[],
    docStartsWithEmphasis: [] as string[],
    manyEmphases: [] as string[],
    issueReference: [] as string[],
    retiredTerm: [] as string[],
    retiredDevTerm: [] as string[],
    matchArmInTs: [] as string[],
    shrinkingTerm: [] as string[],
    metaphor: [] as string[],
    spaceAfterPeriod: [] as string[],
    literalOnly: Object.fromEntries(
      Object.keys(LITERAL_ONLY_TERMS).map((term) => [term, [] as string[]]),
    ) as Record<keyof typeof LITERAL_ONLY_TERMS, string[]>,
    shrinkingDev: Object.fromEntries(
      Object.keys(SHRINKING_DEV_TERMS).map((term) => [term, [] as string[]]),
    ) as Record<keyof typeof SHRINKING_DEV_TERMS, string[]>,
  };
  let files = 0;
  let blocks = 0;
  let docBlocks = 0;

  for (const root of ROOTS) {
    for (const file of sourceFiles(root)) {
      if (!/\.(ts|tsx|rs)$/.test(file)) continue;
      files += 1;
      const name = relative(REPO_ROOT, file);

      for (const block of commentBlocks(readFileSync(file, "utf8"))) {
        blocks += 1;
        if (block.doc) docBlocks += 1;

        if (UNNUMBERED_TODO.test(block.text)) found.unnumberedTodo.push(report(name, block));
        if (block.doc && block.text.startsWith("**")) {
          found.docStartsWithEmphasis.push(report(name, block));
        }
        if (emphasisCount(block.text) >= 2) found.manyEmphases.push(report(name, block));
        if (hasIssueReference(block.text)) found.issueReference.push(report(name, block));
        if (terms.some((term) => block.text.includes(term))) {
          found.retiredTerm.push(report(name, block));
        }
        if (hasShrinkingTerm(block.text)) found.shrinkingTerm.push(report(name, block));
        if (/\.tsx?$/.test(file) && withoutMentions(block.text).includes("マッチアーム")) {
          found.matchArmInTs.push(report(name, block));
        }
        for (const [term] of termsIn(block.text, RETIRED_DEV_TERMS)) {
          found.retiredDevTerm.push(`${term}  ${report(name, block)}`);
        }
        for (const [term] of termsIn(block.text, SHRINKING_DEV_TERMS)) {
          found.shrinkingDev[term as keyof typeof SHRINKING_DEV_TERMS].push(report(name, block));
        }
        if (METAPHOR.test(block.text)) found.metaphor.push(report(name, block));
        if (SPACE_AFTER_PERIOD.test(block.text)) found.spaceAfterPeriod.push(report(name, block));
        for (const [term, pattern] of Object.entries(LITERAL_ONLY_TERMS)) {
          if (pattern.test(block.text)) {
            found.literalOnly[term as keyof typeof LITERAL_ONLY_TERMS].push(report(name, block));
          }
        }
      }
    }
  }
  return { found, files, blocks, docBlocks };
}

describe("走査の部品", () => {
  it("行コメントの塊を、コメント記号ごとに分けて読む", () => {
    const source = ["/// 要約", "/// 続き", "// 実装の説明", "let a = 1; // 行末"].join("\n");
    expect(commentBlocks(source)).toEqual([
      { line: 1, doc: true, text: "要約\n続き" },
      { line: 3, doc: false, text: "実装の説明" },
    ]);
  });

  it("ブロックコメントの記号を落として読む", () => {
    const source = ["const a = 1;", "/**", " * 要約", " *", " * 詳細", " */", "/* 実装 */"];
    expect(commentBlocks(source.join("\n"))).toEqual([
      { line: 2, doc: true, text: "要約\n\n詳細" },
      { line: 7, doc: false, text: "実装" },
    ]);
  });

  it("文字列の中の二重斜線をコメントと読まない", () => {
    expect(commentBlocks('const url = "https://example.com";')).toEqual([]);
  });

  it("番号の無い TODO だけを拾う", () => {
    expect(UNNUMBERED_TODO.test("TODO(#123): 直す")).toBe(false);
    expect(UNNUMBERED_TODO.test("TODO: 直す")).toBe(true);
    expect(UNNUMBERED_TODO.test("FIXME 直す")).toBe(true);
    expect(UNNUMBERED_TODO.test("`TODO` の形")).toBe(false);
    expect(UNNUMBERED_TODO.test("`TODO(#N)` の形")).toBe(false);
  });

  it("TODO の番号を issue の参照に数えない", () => {
    expect(hasIssueReference("TODO(#123): 直す")).toBe(false);
    expect(hasIssueReference("TODO(#123): #456 を見る")).toBe(true);
    expect(hasIssueReference("→ #172")).toBe(true);
    expect(hasIssueReference("`#[derive(Debug)]`")).toBe(false);
  });

  it("強調を数える。改行を挟んでも1か所と読む", () => {
    expect(emphasisCount("平文")).toBe(0);
    expect(emphasisCount("**甲**と**乙**")).toBe(2);
    expect(emphasisCount("**甲\n乙**")).toBe(1);
  });

  it("比喩の語だけを拾い、同じ字を含む一般の語を巻き込まない", () => {
    for (const text of [
      "セッションを取る口",
      "開き口",
      "関門",
      "門番",
      "着手の門",
      "殻へ頼む",
      "コマンドの殻",
      "通知を畳む",
      "時計の番人",
      "panic の受け皿",
      "候補手の控え",
      "競合の窓",
      "match の枝",
      "親の器",
    ]) {
      expect(METAPHOR.test(text), text).toBe(true);
    }
    for (const text of [
      "コマンドの入口",
      "窓口",
      "出口",
      "切り口",
      "専門",
      "部門",
      "地殻",
      "甲殻類",
      "抜け殻",
      "畳み込む",
      "控えめ",
      "再生器",
      "入力機器",
      "容器の量",
    ]) {
      expect(METAPHOR.test(text), text).toBe(false);
    }
  });

  it("句点の後の半角の空白だけを拾う", () => {
    expect(SPACE_AFTER_PERIOD.test("止める。 次へ")).toBe(true);
    expect(SPACE_AFTER_PERIOD.test("止める。次へ")).toBe(false);
    expect(SPACE_AFTER_PERIOD.test("止める。\n次へ")).toBe(false);
    expect(SPACE_AFTER_PERIOD.test("止める。 ")).toBe(false);
  });

  it("減らしていく語を拾い、棋譜解析は数えない", () => {
    expect(hasShrinkingTerm("解析のセッションを取る")).toBe(true);
    expect(hasShrinkingTerm("棋譜解析の結果")).toBe(false);
    expect(hasShrinkingTerm("棋譜解析と解析")).toBe(true);
    expect(hasShrinkingTerm("検討のセッションを取る")).toBe(false);
  });

  it("使わない語を表の列から読み、画面だけの語を外す", () => {
    const table = [
      "| UI の表記 | 使わない語 |",
      "| --- | --- |",
      "| 定跡 | ブック |",
      "| 検討 | 解析（画面で）、分析 |",
      "| 棋譜 | — |",
      "",
      "| 語 | 注意 |",
      "| --- | --- |",
      "| 閉じる | 列が無い表 |",
    ].join("\n");
    expect(retiredTermsIn(table)).toEqual(["ブック", "分析"]);
  });
});

describe("コメントを第三者が読める", () => {
  const terms = retiredTermsIn(readFileSync(join(REPO_ROOT, "CONTEXT.md"), "utf8"));
  const { found, files, blocks, docBlocks } = scan(terms);

  it("求められたら該当の全行を書き出す", () => {
    const destination = process.env.COMMENT_REPORT;
    if (destination) writeFileSync(destination, JSON.stringify(found, null, 2));
    expect(Object.keys(found)).toContain("manyEmphases");
  });

  it("走査が空振りしていない", () => {
    expect(files).toBeGreaterThan(MIN_FILES);
    expect(blocks).toBeGreaterThan(MIN_BLOCKS);
    expect(docBlocks).toBeGreaterThan(MIN_DOC_BLOCKS);
    expect(terms.length, "CONTEXT.md の語の列を読めていない").toBeGreaterThan(0);
  });

  it("TODO と FIXME が issue 番号を持つ", () => {
    expect(found.unnumberedTodo).toEqual([]);
  });

  it("比喩の語を書かない", () => {
    expect(found.metaphor, "関数、経路、検査、判定のうち指している実物の語で書く").toEqual([]);
  });

  it("開発の語を訳語に置き換えない", () => {
    expect(found.retiredDevTerm, "CONTEXT.md の「開発」の表の語で書く").toEqual([]);
  });

  it("TS のコメントにマッチアームを書かない", () => {
    expect(
      found.matchArmInTs,
      "TS に match は無い。if の分かれ目は分岐、switch は case と書く",
    ).toEqual([]);
  });

  it.each(Object.keys(SHRINKING_DEV_TERMS) as (keyof typeof SHRINKING_DEV_TERMS)[])(
    "意味の分かれる語「%s」の塊が基準を超えない",
    (term) => {
      const hits = found.shrinkingDev[term];
      expect(
        hits.length,
        `${SHRINKING_DEV_TERMS[term].instead} のうち、指しているものの語で書く\n${hits.join("\n")}`,
      ).toBeLessThanOrEqual(SHRINKING_DEV_BASELINE[term]);
    },
  );

  it("句点の後に半角の空白を置かない", () => {
    expect(found.spaceAfterPeriod, "強調を外した跡の空白を消す").toEqual([]);
  });

  it.each(Object.keys(LITERAL_ONLY_TERMS) as (keyof typeof LITERAL_ONLY_TERMS)[])(
    "字義どおりにだけ使う語「%s」の塊が基準を超えない",
    (term) => {
      const hits = found.literalOnly[term];
      expect(
        hits.length,
        `比喩として使っていないかを見る。使っていたら指している実物の語で書く\n${hits.join("\n")}`,
      ).toBeLessThanOrEqual(LITERAL_ONLY_BASELINE[term]);
    },
  );

  it.each([
    ["docStartsWithEmphasis", "説明は要約から書く。強調で始めない"],
    ["manyEmphases", "強調は1つの塊に1か所まで。読み落とすと壊れる1文だけに使う"],
    ["issueReference", "番号でなく理由を書く。追跡が要るなら TODO の形にする"],
    ["retiredTerm", "CONTEXT.md の正の語へ揃える"],
    ["shrinkingTerm", "エンジンに読ませ続ける機能は「検討」と書く"],
  ] as const)("%s が基準を超えない", (key, advice) => {
    expect(found[key].length, `${advice}\n${found[key].join("\n")}`).toBeLessThanOrEqual(
      BASELINE[key],
    );
  });
});
