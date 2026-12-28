import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

const HOME_PATH = /(?<![\w./\\])(?:\/Users\/|\/home\/|[A-Z]:\\{1,2}Users\\{1,2})([^/\\\s`'")\]]*)/g;

// `…` は名前を省略したパス、空の文字列はユーザーのフォルダの親のフォルダを表す。
const EXAMPLE_NAMES = new Set(["me", "someone", "x", "…", ""]);

const BINARY = /\.(png|jpe?g|gif|ico|icns|webp|woff2?|ttf|otf|db|bin|zip|gz)$/i;

const homeNamesIn = (text: string): string[] =>
  [...text.matchAll(HOME_PATH)].map((match) => match[1]);

describe("追跡しているファイルに手元のホームディレクトリが無い", () => {
  it("例示用でない名前のホームを指していない", () => {
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: REPO_ROOT, encoding: "utf8" })
      .split("\0")
      .filter((file) => file !== "" && !BINARY.test(file))
      .filter((file) => !file.endsWith("noPersonalPaths.test.ts"))
      .filter((file) => lstatSync(join(REPO_ROOT, file)).isFile());
    expect(files.length, "走査が空振りしている").toBeGreaterThan(1000);

    const offenders = files.flatMap((file) =>
      homeNamesIn(readFileSync(join(REPO_ROOT, file), "utf8"))
        .filter((name) => !EXAMPLE_NAMES.has(name))
        .map((name) => `${file}  ${name}`),
    );

    expect(
      offenders,
      "手元のホームの名前が入っている。例示用の名前（me など）に置き換えること",
    ).toEqual([]);
  });

  it("綴りの判定そのもの", () => {
    expect(homeNamesIn("read book file : /Users/alice/book/a.db")).toEqual(["alice"]);
    expect(homeNamesIn("`/home/bob/engines`")).toEqual(["bob"]);
    expect(homeNamesIn(String.raw`C:\Users\carol\engines`)).toEqual(["carol"]);
    expect(homeNamesIn("/Users/me/ai と /Users/…")).toEqual(["me", "…"]);
    expect(homeNamesIn("https://sites.google.com/site/x/home/shogigui/faq")).toEqual([]);
  });
});
