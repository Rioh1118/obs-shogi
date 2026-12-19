import { describe, expect, it } from "vitest";
import { releaseTagProblem } from "@/__tests__/releaseTag";

/**
 * 公開してきたタグと空打ちのタグ。規則を狭めて、出してきた形を出せなくしない。
 * `v0.1.4` はタグだけがあり、リリースは無い。
 */
const PUBLISHED = [
  "v0.1.0",
  "v0.1.1",
  "v0.1.2",
  "v0.1.3",
  "v0.1.4",
  "v0.1.5",
  "v0.1.6",
  "v0.1.7",
  "v0.2.0",
  "v0.2.1",
  "v0.3.0",
  "v0.3.1",
  "v0.3.2",
  "v0.4.0",
  "v0.0.1-1",
  "v0.0.1-2",
  "v0.0.1-3",
];

describe("リリースのタグの形", () => {
  it.each(PUBLISHED)("出してきた %s を通す", (tag) => {
    expect(releaseTagProblem(tag)).toBeNull();
  });

  it.each(["v255.255.65535", "v0.0.1-65535", "v1.0.0-0", "v10.20.30"])(
    "msi の上限ちょうどまでを通す: %s",
    (tag) => {
      expect(releaseTagProblem(tag)).toBeNull();
    },
  );

  it("msi は + の付く版を受けるが、出す形を vX.Y.Z と vX.Y.Z-N に絞るので断る", () => {
    expect(releaseTagProblem("v1.0.0+1")).toContain("形でない");
  });

  it.each([
    ["v1.0.0-beta.1", "形でない"],
    ["v1.0.0-beta", "形でない"],
    ["v1.0.0-1.2", "形でない"],
    ["v1.0.0-01", "形でない"],
    ["v01.0.0", "形でない"],
    ["1.0.0", "形でない"],
    ["v1.0", "形でない"],
    ["", "形でない"],
    ["v1.0.0-20260830", "上限"],
    ["v256.0.0", "上限"],
    ["v0.256.0", "上限"],
    ["v1.0.65536", "上限"],
    ["v1.0.0-65536", "上限"],
  ])("msi が束ねられない %s を断る（%s）", (tag, reason) => {
    expect(releaseTagProblem(tag)).toContain(reason);
  });
});
