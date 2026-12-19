import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { retiredTermsIn } from "@/__tests__/contextTerms";
import {
  commitMessageProblems,
  RETIRED_DEV_TERMS,
  SHRINKING_DEV_TERMS,
  termsIn,
  withoutMentions,
} from "@/__tests__/devTerms";
import { METAPHOR } from "@/__tests__/metaphorTerms";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * docs、`.claude`、デザインシステムの文書が、開発の語を訳語や比喩に置き換えていないかを見る。
 * コメントは `commentReadability`、コミット本文は `scripts/check-commit-message.mjs` が同じ一覧で見る。
 *
 * 記録（ADR、過去の監査、提案、作業の記録、調べた事実）は書いた時点の写しなので見ない。
 * 語を定義する `CONTEXT.md` と用語集は、使わない語を名指しするので見ない。
 * 「」とバッククォートの中は語への言及なので数えない。
 */

/** 比喩の語を含む行の数。下げる方だけに動かす */
const METAPHOR_BASELINE = 163;

/** `SHRINKING_DEV_TERMS` を含む行の数。下げる方だけに動かす */
const SHRINKING_BASELINE: Record<keyof typeof SHRINKING_DEV_TERMS, number> = {
  綴り: 118,
  撃: 69,
  握: 41,
  張る: 31,
  名乗り: 56,
  素通し: 20,
  手放す: 7,
  箱: 38,
};

/** 走査が壊れて0件になったことを「違反が無い」と読ませないための下限。実測より下に置く */
const MIN_FILES = 130;

/** `.claude` は手順だけを見る。作業の記録と調べた事実の置き場は見ない */
const ROOTS = ["docs", ".claude/skills", ".claude/rules", ".claude/hooks", "design-system"];

/** 見ない場所。リポジトリのルートからの相対パスの頭で比べる */
const SKIPPED = [
  "docs/decisions/",
  "docs/archive/",
  "docs/audits/",
  "docs/proposals/",
  "docs/readability-progress.md",
  "design-system/node_modules/",
  "design-system/explorations/",
  "design-system/decisions/",
  "design-system/references/",
  "design-system/CHANGELOG.md",
  // `design-system/` へのシンボリックリンク。同じ文書を2回数えない
  ".claude/skills/obs-shogi-design-system/",
];

/** ルートの Markdown のうち、語を定義するものと、外から写したもの */
const SKIPPED_ROOT_FILES = ["CONTEXT.md", "LICENSE.md", "THIRD-PARTY-NOTICES.md"];

function isSkipped(path: string): boolean {
  return SKIPPED.some((prefix) => path.startsWith(prefix)) || path.endsWith("glossary.md");
}

function markdownFiles(): string[] {
  const inRoots = ROOTS.flatMap((root) =>
    readdirSync(join(REPO_ROOT, root), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(REPO_ROOT, join(entry.parentPath, entry.name)).split(sep).join("/"))
      .filter((path) => path.endsWith(".md") && !isSkipped(path)),
  );
  const atRoot = readdirSync(REPO_ROOT).filter(
    (file) => file.endsWith(".md") && !SKIPPED_ROOT_FILES.includes(file),
  );
  return [...inRoots, ...atRoot];
}

function scan() {
  const found = {
    retired: [] as string[],
    metaphor: [] as string[],
    shrinking: Object.fromEntries(
      Object.keys(SHRINKING_DEV_TERMS).map((term) => [term, [] as string[]]),
    ) as Record<keyof typeof SHRINKING_DEV_TERMS, string[]>,
  };
  const files = markdownFiles();
  for (const path of files) {
    const text = withoutMentions(readFileSync(join(REPO_ROOT, path), "utf8"));
    text.split("\n").forEach((line, index) => {
      const at = `${path}:${index + 1}  ${line.trim().slice(0, 60)}`;
      for (const [term] of termsIn(line, RETIRED_DEV_TERMS)) found.retired.push(`${term}  ${at}`);
      if (METAPHOR.test(line)) found.metaphor.push(at);
      for (const [term] of termsIn(line, SHRINKING_DEV_TERMS)) {
        found.shrinking[term as keyof typeof SHRINKING_DEV_TERMS].push(at);
      }
    });
  }
  return { found, files: files.length };
}

describe("語の判定の部品", () => {
  it("「」とバッククォートとコードの囲みの中を語への言及として除く", () => {
    const text = "「確かめ」を `頼み` に\n```\n名簿\n```\n呼び手";
    expect(withoutMentions(text)).toBe("を  に\n\n\n\n呼び手");
  });

  it.each([
    ["王手放置", SHRINKING_DEV_TERMS],
    ["把握する", SHRINKING_DEV_TERMS],
    ["主張する", SHRINKING_DEV_TERMS],
    ["攻撃", SHRINKING_DEV_TERMS],
    ["駒箱", SHRINKING_DEV_TERMS],
  ])("一般の語「%s」を開発の語に数えない", (text, terms) => {
    expect(termsIn(text, terms)).toEqual([]);
  });

  it.each(["網羅する", "糸口", "連鎖", "窓口", "根拠", "根本", "屋根"])(
    "一般の語「%s」を比喩に数えない",
    (text) => {
      expect(METAPHOR.test(text)).toBe(false);
    },
  );

  it.each(["最後の網", "糸を立てる", "受け手の鎖", "検索の窓", "ツリーの根", "根から組み直す"])(
    "比喩「%s」を拾う",
    (text) => {
      expect(METAPHOR.test(text)).toBe(true);
    },
  );

  it("コミット本文は、git の注釈行と差分を読まず、言及を除いて語を拾う", () => {
    const message = [
      "fix: 確かめを直す",
      "",
      "「頼み」をリクエストと書く。",
      "# 頼み（注釈）",
      "# ------------------------ >8 ------------------------",
      "名簿",
    ].join("\n");
    expect(commitMessageProblems(message)).toEqual([
      "確かめ → テスト（合否を出す）・確認（人か AI が見る）・検査（コードが条件を見る）: fix: 確かめを直す",
    ]);
  });

  it("コミット本文では、件数の上限で見ている語と比喩も止める", () => {
    expect(commitMessageProblems("綴りを直す\n最後の網")).toHaveLength(2);
  });
});

describe("文書が開発の語を訳語や比喩に置き換えない", () => {
  const { found, files } = scan();

  it("走査が空振りしていない", () => {
    expect(files).toBeGreaterThan(MIN_FILES);
  });

  it("使わない語が CONTEXT.md の「使わない語」に載っている", () => {
    const listed = retiredTermsIn(readFileSync(join(REPO_ROOT, "CONTEXT.md"), "utf8"));
    expect(Object.keys(RETIRED_DEV_TERMS).filter((term) => !listed.includes(term))).toEqual([]);
  });

  it("訳語に置き換えた語を書かない", () => {
    expect(found.retired, "CONTEXT.md の「開発」の表の語で書く").toEqual([]);
  });

  it("比喩の語の行が基準を超えない", () => {
    expect(
      found.metaphor.length,
      `指している実物の語で書く\n${found.metaphor.join("\n")}`,
    ).toBeLessThanOrEqual(METAPHOR_BASELINE);
  });

  it.each(Object.keys(SHRINKING_DEV_TERMS) as (keyof typeof SHRINKING_DEV_TERMS)[])(
    "意味の分かれる語「%s」の行が基準を超えない",
    (term) => {
      const hits = found.shrinking[term];
      expect(
        hits.length,
        `${SHRINKING_DEV_TERMS[term].instead} のうち、指しているものの語で書く\n${hits.join("\n")}`,
      ).toBeLessThanOrEqual(SHRINKING_BASELINE[term]);
    },
  );
});
