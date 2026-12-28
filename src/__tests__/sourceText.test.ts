import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf, commentsOf } from "@/__tests__/sourceText";

const MIN_CHECK_FILES = 60;

describe("codeOf", () => {
  test("行コメントとブロックコメントを落とす", () => {
    expect(codeOf("const a = 1; // note\n/* block */\nconst b = 2;")).toContain("const a");
    expect(codeOf("// only\nconst b = 2;")).not.toContain("only");
  });

  test("複数行のブロックを閉じるまで落とす", () => {
    const body = ["/**", " * makeKifuCursor を説明する", " */", "const a = 1;"].join("\n");

    expect(codeOf(body)).not.toContain("makeKifuCursor");
    expect(codeOf(body)).toContain("const a = 1;");
  });

  test("文字列リテラル中のブロック開始でコードを飲み込まない", () => {
    const body = ['const p = "icons/*.png";', 'const glyph = "☗";', "/** 閉じ */"].join("\n");

    expect(codeOf(body)).toContain("☗");
  });

  test("ブロックの外の行頭 * はコードとして残す", () => {
    const body = ["const x =", "  1", "  * C.makeKifuCursor(0, [], k).tesuu;"].join("\n");

    expect(codeOf(body)).toContain("makeKifuCursor");
  });

  test("末尾コメントは落とすが、左のコードは残す", () => {
    const line = "const c = makeKifuCursor(1, [], p); // 直に呼ばないこと";

    expect(codeOf(line)).toContain("makeKifuCursor(1");
    expect(codeOf(line)).not.toContain("直に呼ばないこと");
  });

  test("ブロックの閉じの右にあるコードは残す", () => {
    expect(codeOf("/* 説明\n*/ export const bad = makeKifuCursor(0, [], k);")).toContain(
      "makeKifuCursor",
    );
  });

  test("1行で開閉したブロックの右にあるコードは残す", () => {
    expect(codeOf("/* 一覧を組むだけ */ const c = makeKifuCursor(1, [], p);")).toContain(
      "makeKifuCursor",
    );
  });
});

describe("codeOf（shell）", () => {
  test("`#` のコメントを落とす", () => {
    expect(
      codeOf("# CLAUDE_PROJECT_DIR は使っていない\ngate_flatten() {\n", "shell"),
    ).not.toContain("CLAUDE_PROJECT_DIR");
  });

  test("行頭の `#` は2行目以降でも落とす", () => {
    const body = "needs_ts=1\n# OLD_NAME のこと\nneeds_rust=1\n# OTHER_NAME のこと\ndone\n";

    expect(codeOf(body, "shell")).not.toContain("OLD_NAME");
    expect(codeOf(body, "shell")).not.toContain("OTHER_NAME");
    expect(codeOf(body, "shell")).toContain("needs_rust=1");
  });

  test("行頭が `#` でないコード行は残す", () => {
    expect(codeOf("gate_kinds_for_path() {\n", "shell")).toContain("gate_kinds_for_path");
  });

  test("`//` を含むコード行を切らない", () => {
    expect(codeOf("sed -E 's/x//' | tr a b\n", "shell")).toContain("tr a b");
  });

  test("行末の `#` も落とす", () => {
    expect(codeOf("needs_ts=1  # OLD_NAME のこと\n", "shell")).not.toContain("OLD_NAME");
    expect(codeOf("needs_ts=1  # OLD_NAME のこと\n", "shell")).toContain("needs_ts=1");
  });

  test("shebang は残す", () => {
    expect(codeOf("#!/usr/bin/env bash\nneeds_ts=1\n", "shell")).toContain("/usr/bin/env");
  });

  test("語の途中の `#` は切らない", () => {
    expect(codeOf("kinds=${kinds# }\n", "shell")).toContain("${kinds# }");
    expect(codeOf("if [ $# -eq 0 ]\n", "shell")).toContain("$#");
  });

  test("引用符の中の `#` でコメントが始まらない", () => {
    const line = "grep 'gate_x # y' file 'gate_z # w' tail\n";

    expect(codeOf(line, "shell")).toContain("tail");
    expect(codeOf(line, "shell")).not.toContain("gate_x");
    expect(codeOf(line, "shell")).not.toContain("gate_z");
  });

  test("引用符の中の名前は数えない", () => {
    const line = 'expect_kinds "ts rust" "src-tauri/tests/root_guard.rs"\n';

    expect(codeOf(line, "shell")).not.toContain("root_guard");
    expect(codeOf(line, "shell")).toContain("expect_kinds");
  });

  test("空の引用符も落とす", () => {
    const line = 'expect_dir "" "GIT_DIR=$target/.git git commit -m x" "$here"\n';

    expect(codeOf(line, "shell")).not.toContain("GIT_DIR");
    expect(codeOf(line, "shell")).toContain("expect_dir");
  });
});

const HAND_ROLLED = /replace\(\s*\/\\\/\\\*/;

describe("commentsOf", () => {
  test("行頭で開くブロックを拾う", () => {
    expect(commentsOf("/** 説明 `FOO_BAR` */\nconst a = 1;\n")).toContain("FOO_BAR");
  });

  test("インデントして開くブロックも拾う", () => {
    expect(commentsOf("function f() {\n  /** `FOO_BAR` */\n  return 1;\n}\n")).toContain("FOO_BAR");
  });

  test("行コメントを拾う", () => {
    expect(commentsOf("const a = 1; // `FOO_BAR` のこと\n")).toContain("FOO_BAR");
  });

  test("行の途中で開いたブロックは拾わない", () => {
    expect(commentsOf("const a = 1; /* `FOO_BAR` */\n")).not.toContain("FOO_BAR");
  });

  test("ブロックの前にある行コメントも拾う", () => {
    expect(commentsOf("// `FOO_BAR` のこと\n/** 説明 */\nconst a = 1;\n")).toContain("FOO_BAR");
  });

  test("閉じないブロックは末尾まで拾う", () => {
    expect(commentsOf("/** 説明\n * `FOO_BAR`\n")).toContain("FOO_BAR");
  });

  test("コードは残さない", () => {
    expect(commentsOf("const FOO_BAR = 1;\n")).not.toContain("FOO_BAR");
  });

  test("ブロックの右に書いたコードも残さない", () => {
    expect(commentsOf("/** 説明 */ const FOO_BAR = 1;\n")).not.toContain("FOO_BAR");
  });

  test("シェルの行コメントを拾う", () => {
    expect(commentsOf("needs_ts=1  # `FOO_BAR` のこと\n", "shell")).toContain("FOO_BAR");
    expect(commentsOf("# `FOO_BAR` のこと\nneeds_ts=1\n", "shell")).toContain("FOO_BAR");
  });

  test("シェルのコードは残さない", () => {
    expect(commentsOf("gate_kinds_for_path() {\n", "shell")).not.toContain("gate_kinds_for_path");
  });
});

describe("コメント除去の持ち主", () => {
  test("検査は自前のコメント除去を持たない", () => {
    const checks = tsFiles(SRC, { includeTests: true })
      .map((path) => relative(REPO_ROOT, path))
      .filter((rel) => rel.startsWith("src/__tests__/"));
    expect(checks.length, "走査が空振りしている").toBeGreaterThanOrEqual(MIN_CHECK_FILES);
    const offenders = checks.filter((rel) => HAND_ROLLED.test(readFileSync(rel, "utf8"))).sort();

    expect(offenders, "`sourceText.ts` の codeOf を使うこと").toEqual([]);
  });
});
