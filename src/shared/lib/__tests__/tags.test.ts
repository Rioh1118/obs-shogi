import { describe, expect, test } from "vitest";
import { appendTags, parseCommaSeparatedTags, sameTags, tagsWithDraft } from "@/shared/lib/tags";

describe("appendTags", () => {
  test("前後の空白を除き、空のものともうあるものを捨てる", () => {
    expect(appendTags(["研究"], [" 終盤 ", "", "  ", "研究", "終盤"], 10)).toEqual([
      "研究",
      "終盤",
    ]);
  });

  test("上限に達したら、残りを捨てる", () => {
    expect(appendTags(["a"], ["b", "c", "d"], 3)).toEqual(["a", "b", "c"]);
  });

  test("渡した並びは変えない", () => {
    const tags = ["a"];
    appendTags(tags, ["b"], 10);
    expect(tags).toEqual(["a"]);
  });
});

test("tagsWithDraft は、打ちかけの文字を区切りで割って足す", () => {
  expect(tagsWithDraft(["研究"], " 終盤、要検討 ", 10)).toEqual(["研究", "終盤", "要検討"]);
  expect(tagsWithDraft(["研究"], "  ", 10)).toEqual(["研究"]);
});

describe("parseCommaSeparatedTags", () => {
  test("カンマで割り、空白・空・重複を除く。並びは文字列の順（AC-M26）", () => {
    expect(parseCommaSeparatedTags("研究, 角換わり,,研究 ,終盤")).toEqual([
      "研究",
      "角換わり",
      "終盤",
    ]);
  });

  test("読点では割らない", () => {
    expect(parseCommaSeparatedTags("研究、角換わり")).toEqual(["研究、角換わり"]);
  });

  test("11個以上でも全部を返す", () => {
    const many = Array.from({ length: 12 }, (_, i) => `t${i}`);
    expect(parseCommaSeparatedTags(many.join(","))).toEqual(many);
  });
});

test("sameTags は順まで比べる", () => {
  expect(sameTags(["a", "b"], ["a", "b"])).toBe(true);
  expect(sameTags(["a", "b"], ["b", "a"])).toBe(false);
  expect(sameTags(["a"], ["a", "b"])).toBe(false);
});
