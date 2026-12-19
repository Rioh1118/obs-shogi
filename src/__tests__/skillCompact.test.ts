import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * skill が手順書として読み切れる長さに収まっていること。
 *
 * 書き足しだけを続けると指示どうしがぶつかり、どれかが守られなくなる。
 * 上限に当たったら数字を上げず、`/gl-kit:skill-tidy` の手順で圧縮する。
 * 説明文は呼ばれる前から毎回読まれるので、本文より厳しく見る。
 */
const MAX_LINES = 200;
const MAX_DESCRIPTION_CHARS = 200;

/** 走査が空振りして「0件」になったことを「違反が無い」と読ませないための下限 */
const MIN_SKILLS = 6;

const SKILLS_DIR = join(REPO_ROOT, ".claude", "skills");

function skills(): { name: string; text: string }[] {
  return readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      text: readFileSync(join(SKILLS_DIR, entry.name, "SKILL.md"), "utf8"),
    }));
}

function descriptionOf(text: string): string {
  return /^description: (.*)$/m.exec(text)?.[1] ?? "";
}

/** 走査が空振りして「0件」になったことを「違反が無い」と読ませないための下限 */
const MIN_STEPS = 30;

function stepSectionsOf(text: string): { heading: string; body: string }[] {
  const withoutFences = text.replace(/^```[\s\S]*?^```/gm, "");
  return withoutFences.split(/^(?=## )/m).flatMap((section) => {
    const heading = /^## (手順\d+[^\n]*)/.exec(section)?.[1];
    return heading === undefined ? [] : [{ heading, body: section }];
  });
}

describe("skill が読み切れる長さに収まっている", () => {
  it("本文が上限の行数以内", () => {
    const found = skills();
    expect(found.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_SKILLS);

    const tooLong = found
      .filter(({ text }) => text.split("\n").length > MAX_LINES)
      .map(({ name }) => name);

    expect(tooLong, "長すぎる。/gl-kit:skill-tidy で圧縮すること").toEqual([]);
  });

  it("説明文があり、上限の文字数以内", () => {
    const offenders = skills()
      .filter(({ text }) => {
        const length = descriptionOf(text).length;
        return length === 0 || length > MAX_DESCRIPTION_CHARS;
      })
      .map(({ name }) => name);

    expect(offenders, "説明文が無いか長すぎる。いつ使うかだけを書くこと").toEqual([]);
  });

  it("各手順に、終わったと判定できる完了条件がある", () => {
    const sections = skills().flatMap(({ name, text }) =>
      stepSectionsOf(text).map((section) => ({ name, ...section })),
    );
    expect(sections.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_STEPS);

    const missing = sections
      .filter(({ body }) => !/^完了[:：]/m.test(body))
      .map(({ name, heading }) => `${name}: ${heading}`);

    expect(missing, "手順の節の中に `完了: ` の行を置くこと").toEqual([]);
  });

  it("手順の節の切り出しそのもの", () => {
    const text = [
      "## 手順1: 書く",
      "本文",
      "```markdown",
      "## 見出しの雛形",
      "```",
      "完了: 書いた。",
      "## 手順2: 渡す",
      "本文",
      "## 報告",
      "完了: 渡した。",
    ].join("\n");
    expect(stepSectionsOf(text)).toEqual([
      { heading: "手順1: 書く", body: expect.stringContaining("完了: 書いた。") },
      { heading: "手順2: 渡す", body: expect.not.stringContaining("完了") },
    ]);
  });

  it("説明文の読み取りそのもの", () => {
    expect(descriptionOf("---\nname: a\ndescription: いつ使うか\n---\n")).toBe("いつ使うか");
    expect(descriptionOf("---\nname: a\n---\n")).toBe("");
  });
});
