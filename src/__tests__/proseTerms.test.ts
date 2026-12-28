import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { REPO_ROOT } from "@/__tests__/walk";

const TERMS = join(REPO_ROOT, "scripts/prose-terms.tsv");
const CHECK = join(REPO_ROOT, "scripts/check-prose-terms.mjs");
const MESSAGE_CHECK = join(REPO_ROOT, "scripts/check-commit-message.mjs");
const EXAMPLE_SEPARATOR = "｜";

function run(script: string, args: string[], input = "", cwd?: string) {
  const result = spawnSync("node", [script, ...args], { input, cwd, encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

function checkText(text: string, options: string[] = []) {
  return run(CHECK, [...options, "--stdin"], text);
}

function directoryWith(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "prose-terms-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

function repositoryWith(files: Record<string, string>, tracked = true) {
  const dir = directoryWith(files);
  spawnSync("git", ["init", "-q"], { cwd: dir });
  if (tracked) spawnSync("git", ["add", "-A"], { cwd: dir });
  return dir;
}

function messageCheck(message: string) {
  const file = join(directoryWith({ "message.txt": message }), "message.txt");
  return run(MESSAGE_CHECK, [file]);
}

function examplesOf(cell: string | undefined) {
  return cell === undefined || cell === "" ? [] : cell.split(EXAMPLE_SEPARATOR);
}

describe("使用しない語の一覧", () => {
  const rows = readFileSync(TERMS, "utf8")
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => line.split("\t"));

  test("全部の行に、分類、語、有効な正規表現、代わりに使用する語がある", () => {
    expect(rows.length).toBeGreaterThan(100);
    for (const row of rows) {
      expect([4, 5, 6], row.join(" / ")).toContain(row.length);
      expect(row[0], row.join(" / ")).toMatch(/^[A-H]$/);
      expect(() => new RegExp(row[2]), row.join(" / ")).not.toThrow();
      expect(row[3], row.join(" / ")).not.toBe("");
    }
    expect(new Set(rows.map((row) => row[1])).size).toBe(rows.length);
  });

  test("全部の行の正規表現が、検出する例の全部、または語の列の語を入れた文を検出する", () => {
    const undetected = rows.flatMap(([, words, pattern, , detected]) => {
      const regex = new RegExp(pattern);
      const examples = examplesOf(detected);
      if (examples.length > 0) return examples.filter((example) => !regex.test(example));
      return words
        .split("、")
        .filter(
          (word) =>
            ![word, `値を${word}。`, `${word}を確認する。`, `これは${word}である。`].some((text) =>
              regex.test(text),
            ),
        );
    });

    expect(undetected).toEqual([]);
  });

  test("全部の行の正規表現が、検出しない例を検出しない", () => {
    const detected = rows.flatMap(([, , pattern, , , rejected]) =>
      examplesOf(rejected).filter((example) => new RegExp(pattern).test(example)),
    );

    expect(detected).toEqual([]);
  });

  test("否定の先読みまたは否定の後読みがある行には、検出しない例がある", () => {
    const missing = rows.filter(
      ([, , pattern, , , rejected]) => /\(\?<?!/.test(pattern) && examplesOf(rejected).length === 0,
    );

    expect(missing.map((row) => row[1])).toEqual([]);
  });

  test("否定の先読みと否定の後読みの文字クラスの字を1つ削除すると、検出しない例のどれかを検出する", () => {
    const unexercised = rows.flatMap(([, word, pattern, , , rejected]) => {
      const examples = examplesOf(rejected);
      return [...pattern.matchAll(/\(\?<?!\[([^\]\\-]+)\]\)/g)].flatMap((lookaround) =>
        [...lookaround[1]]
          .filter((char) => {
            const kept = lookaround[1].replace(char, "");
            const start = lookaround.index;
            const weakened =
              pattern.slice(0, start) +
              (kept === "" ? "" : lookaround[0].replace(lookaround[1], kept)) +
              pattern.slice(start + lookaround[0].length);
            return !examples.some((example) => new RegExp(weakened).test(example));
          })
          .map((char) => `${word}: ${char}`),
      );
    });

    expect(unexercised).toEqual([]);
  });

  test.each([
    "根拠を記載する。有効かどうかを判定する。無効かどうかを確認する。",
    "処理を停止または中止する。禁止または防止する。依頼または信頼する。",
    "更新の時刻までを取得する。欠落と重複を確認する。出典を記載せずに引用しない。",
    "香落ち、角落ち、飛車落ち、二枚落ち、左五枚落ちの手合割。駒落ちの棋譜。",
    "秘密鍵と公開鍵を作成する。フロントマターを記載する。フロントエンドで表示する。",
    "静的解析を実行する。構文解析に失敗する。棋譜解析は存在しない。状態機械を定義する。",
    "本文を作成し直す。規則を見直す。もう一度やり直す。数が足りない。足し算をする。",
    "前提を踏まえて決定する。落ち着いて確認する。読み落とした行がある。機械的に置き換える。",
    "枝刈りをする。平方根を計算する。試験的に追加する。面倒な処理である。複写する。",
    "ゲートウェイに接続する。スパースな配列である。ガイドブックを読む。",
    "判断を記録する。処理を中断する。診断の結果を表示する。主張を記載する。拡張する。",
    "定跡の行き止まりを表示する。原因を突き止める。使用を控える。次の通り、記載する。",
  ])("一般の語を検出しない: %s", (text) => {
    expect(checkText(`${text}\n`).output).toContain("行と語の組: 0");
  });

  test.each([
    ["テストを通さずにコミットする。", "通す、通る"],
    ["ここへ足す。", "足す"],
    ["- 直す", "直す"],
    ["1行足す。", "足す"],
    ["不具合が直る。", "直す"],
    ["CI は緑である。", "緑、赤（テストの結果）"],
    ["新しい版から変更した。", "版"],
    ["検証ゲートがコミットを拒否する。", "ゲート"],
    ["再生器が値を返す。", "再生器"],
    ["文字列をパースする。", "パース"],
  ])("検出する: %s", (text, word) => {
    const result = checkText(`${text}\n`);

    expect(result.status).toBe(1);
    expect(result.output).toContain(`「${word}」`);
  });
});

describe("使用しない語の検査", () => {
  test("使用しない語がある行を、語、代わりに使用する語、行の文と一緒に表示して、終了コード 1 で終了する", () => {
    const result = checkText("値を確かめる。\n");

    expect(result.status).toBe(1);
    expect(result.output).toContain(
      "<標準入力>:1: 「確かめ」は使用しない。代わりに使用する語: 確認する",
    );
    expect(result.output).toContain("\n    値を確かめる。\n");
  });

  test("`--summary` は、語ごとの件数だけを表示して、終了コード 1 で終了する", () => {
    const result = checkText("値を確かめる。\n結果を確かめる。\n", ["--summary"]);

    expect(result.status).toBe(1);
    expect(result.output).toMatch(/^ +2 確かめ$/m);
    expect(result.output).not.toContain("は使用しない");
  });

  test("かぎ括弧または逆引用符で囲んだ語は、検出しない", () => {
    expect(checkText("「確かめる」と `確かめ` は使用しない。\n").status).toBe(0);
  });

  test("かぎ括弧の中のかぎ括弧の後の語は、検出しない", () => {
    expect(checkText("テストは「「閉じる」を押して確かめる」である。\n").status).toBe(0);
  });

  test("かぎ括弧を閉じた後の語は、検出する", () => {
    expect(checkText("「「閉じる」を押す」を確かめる。\n").status).toBe(1);
  });

  test.each([
    ["引数がない", []],
    ["定義していないオプション", ["--sumary", "--stdin"]],
    ["`--stdin` とパス", ["--stdin", "a.md"]],
    ["`--all` とパス", ["--all", "a.md"]],
  ])("%s 場合は、使用方法を表示して、終了コード 2 で終了する", (_, args) => {
    const dir = repositoryWith({ "a.md": "値を確かめる。\n" });
    const result = run(CHECK, args, "値を確かめる。\n", dir);

    expect(result.status).toBe(2);
    expect(result.output).toContain("使用方法:");
  });

  test("git が管理していないファイルも、パスを指定すると検査する", () => {
    const dir = repositoryWith({ "a.md": "値を確かめる。\n" }, false);

    expect(run(CHECK, ["a.md"], "", dir).status).toBe(1);
  });

  test.each([
    ["no-such-file.md", "git が管理するファイルがない"],
    ["a.tsv", "検査の対象ではない種類のファイルである"],
    ["data", "検査の対象の種類のファイルがない"],
  ])("検査できないパスは、理由を表示して、終了コード 2 で終了する: %s", (path, reason) => {
    const dir = repositoryWith({
      "a.tsv": "値を確かめる\n",
      "data/b.txt": "値を確かめる\n",
      "ok.md": "問題はない。\n",
    });

    for (const args of [[path], ["ok.md", path]]) {
      const result = run(CHECK, args, "", dir);

      expect(result.status).toBe(2);
      expect(result.output).toContain(reason);
    }
  });

  test("git のリポジトリではないディレクトリでは、終了コード 2 で終了する", () => {
    const dir = directoryWith({ "a.md": "値を確かめる。\n" });

    expect(run(CHECK, ["a.md"], "", dir).status).toBe(2);
    expect(run(CHECK, ["--all"], "", dir).status).toBe(2);
  });

  test("パスは、どのディレクトリで実行しても、リポジトリのルートからの相対パスで表示する", () => {
    const dir = repositoryWith({
      "root.md": "値を確かめる。\n",
      "sub/inner.md": "値を確かめる。\n",
    });

    for (const path of ["inner.md", "."]) {
      const result = run(CHECK, [path], "", join(dir, "sub"));

      expect(result.output).toContain("sub/inner.md:1:");
      expect(result.output).not.toContain("root.md");
      expect(result.output).toContain("行と語の組: 1");
    }
  });

  test("同じファイルを複数のパスで指定しても、1回だけ検査する", () => {
    const dir = repositoryWith({ "a.md": "値を確かめる。\n" });

    expect(run(CHECK, ["a.md", "a.md", "."], "", dir).output).toContain("行と語の組: 1");
  });

  test("`--all` は、リポジトリの中のどのディレクトリで実行しても、全部のファイルを検査する", () => {
    const dir = repositoryWith({ "a.md": "値を確かめる。\n", "sub/b.md": "問題はない。\n" });
    const result = run(CHECK, ["--all"], "", join(dir, "sub"));

    expect(result.status).toBe(1);
    expect(result.output).toContain("a.md:1:");
  });

  test("`--all` は、作業ツリーから削除したファイルを検査しない", () => {
    const dir = repositoryWith({ "a.md": "値を確かめる。\n", "b.md": "問題はない。\n" });
    rmSync(join(dir, "a.md"));

    expect(run(CHECK, ["--all"], "", dir).status).toBe(0);
  });

  test("ライセンスの文のファイルは、パスを指定しても検査しない", () => {
    const dir = repositoryWith({
      "LICENSE.md": "値を確かめる。\n",
      "THIRD-PARTY-NOTICES.md": "値を確かめる。\n",
      "scripts/license-texts/a.md": "値を確かめる。\n",
    });
    const named = run(CHECK, ["LICENSE.md"], "", dir);

    expect(run(CHECK, ["--all"], "", dir).status).toBe(0);
    expect(named.status).toBe(0);
    expect(named.output).toContain("LICENSE.md: 検査しないファイルである");
  });

  test("デザインシステムの評価に入力する依頼の例は検査しない。採点の基準は検査する", () => {
    const prompt = { "design-system/evals/a/prompt.md": "値を確かめる。\n" };
    const grader = { "design-system/evals/a/graders/01.md": "値を確かめる。\n" };

    expect(run(CHECK, ["--all"], "", repositoryWith(prompt)).status).toBe(0);
    expect(run(CHECK, ["--all"], "", repositoryWith(grader)).status).toBe(1);
  });

  test("シンボリックリンクのパスで起動しても、検査する", () => {
    const link = join(mkdtempSync(join(tmpdir(), "prose-terms-")), "scripts");
    symlinkSync(join(REPO_ROOT, "scripts"), link);

    expect(run(join(link, "check-prose-terms.mjs"), ["--stdin"], "値を確かめる。\n").status).toBe(
      1,
    );
  });
});

describe("検査する行", () => {
  const COMMENT = "値を確かめる";
  const cases: [string, string, number[], number[]][] = [
    ["a.md", `${COMMENT}。\n\n\`\`\`\n${COMMENT}\n\`\`\`\n${COMMENT}。\n`, [1, 6], [4]],
    ["A.MD", `${COMMENT}。\n`, [1], []],
    ["a.ts", `const label = "確かめる";\n// ${COMMENT}\n`, [2], [1]],
    ["a.ts", `const a = 1; /* ${COMMENT} */\n/*\n  ${COMMENT}\n*/\n`, [1, 3], []],
    ["a.ts", `const url = "x//${COMMENT}";\nconst text = \`\n// ${COMMENT}\n\`;\n`, [], [1, 3]],
    ["a.ts", "// 「確かめる」と `確かめ` は使用しない\n", [], [1]],
    ["a.mts", `// ${COMMENT}\n`, [1], []],
    ["a.js", `// ${COMMENT}\n`, [1], []],
    ["a.mjs", `// ${COMMENT}\n`, [1], []],
    ["a.cjs", `// ${COMMENT}\n`, [1], []],
    [
      "a.tsx",
      `const a = (\n  <p> // ${COMMENT}\n    {/*\n      ${COMMENT}\n    */} // ${COMMENT}\n  </p>\n);\n`,
      [4],
      [2, 5],
    ],
    ["a.tsx", `const a = (\n  <> // ${COMMENT}\n    x\n  </>\n);\n`, [], [2]],
    ["a.tsx", `const a = (\n  <p>\n    <br /> // ${COMMENT}\n  </p>\n);\n`, [], [3]],
    ["a.tsx", `const a = (\n  <p>\n    <b>x</b> // ${COMMENT}\n  </p>\n);\n`, [], [3]],
    ["a.jsx", `const a = (\n  <p>\n    // ${COMMENT}\n  </p>\n); // ${COMMENT}\n`, [5], [3]],
    ["a.rs", `fn a() {} /// ${COMMENT}\nconst A: &str = "// ${COMMENT}";\n`, [1], [2]],
    ["a.rs", `/* 外 /* 内 */ ${COMMENT} */\nfn a() {}\n`, [1], []],
    ["a.rs", `/*\n ${COMMENT}\n*/\nfn a() {}\n`, [2], []],
    ["a.rs", `const A: &str = r#"// ${COMMENT} " "#;\nconst B: u8 = 1; // ${COMMENT}\n`, [2], [1]],
    [
      "a.rs",
      `const A: char = '"'; // ${COMMENT}\nconst B: char = '\\''; // ${COMMENT}\n`,
      [1, 2],
      [],
    ],
    ["a.rs", `const A: &str = "\\"// ${COMMENT}";\nconst B: u8 = 1; // ${COMMENT}\n`, [2], [1]],
    ["a.scss", `.a { color: red; } // ${COMMENT}\n/* 値を\n確かめる */\n`, [1, 3], []],
    [
      "a.scss",
      `.a { content: "// ${COMMENT}"; }\n.b { background: url(//example.com/${COMMENT}); }\n`,
      [],
      [1, 2],
    ],
    ["a.css", `.a { color: red; } /* ${COMMENT} */\n.b { color: red; } // ${COMMENT}\n`, [1], [2]],
    [
      "a.json",
      `{\n  // ${COMMENT}\n  "a": "// ${COMMENT}",\n  /* ${COMMENT} */\n  "b": 1\n}\n`,
      [2, 4],
      [3],
    ],
    ["a.yml", `key: value # ${COMMENT}\nurl: 'a # ${COMMENT}'\nid: a#${COMMENT}\n`, [1], [2, 3]],
    ["a.yml", `run: |\n  # ${COMMENT}\n  echo a\nkey: value # ${COMMENT}\n`, [4], [2]],
    ["a.yml", `- |\n  # ${COMMENT}\n- a # ${COMMENT}\n`, [3], [2]],
    ["a.yml", `run: | # ${COMMENT}\n  # ${COMMENT}\n`, [1], [2]],
    ["a.yaml", `key: value # ${COMMENT}\n`, [1], []],
    ["a.toml", `key = 1 # ${COMMENT}\n`, [1], []],
    ["a.py", `x = 1  # ${COMMENT}\n`, [1], []],
    [".gitignore", `# ${COMMENT}\ndist\n`, [1], []],
    [".prettierignore", `# ${COMMENT}\ndist\n`, [1], []],
    ["a.sh", `#!/bin/sh ${COMMENT}\n# ${COMMENT}\necho '# ${COMMENT}'\n`, [2], [1, 3]],
    ["a.sh", `echo "a \\" # ${COMMENT}"\necho b # ${COMMENT}\n`, [2], [1]],
    ["a.html", `<p>${COMMENT}</p>\n<!-- 値を\n確かめる -->\n`, [3], [1]],
    [
      "a.html",
      `<style>\n  /* ${COMMENT} */\n</style>\n<script>\n  // ${COMMENT}\n  const a = "<!-- ${COMMENT} -->";\n</script>\n`,
      [2, 5],
      [6],
    ],
    ["a.svg", `<svg>\n  <!-- ${COMMENT} -->\n  <text>${COMMENT}</text>\n</svg>\n`, [2], [3]],
  ];
  const files = Object.fromEntries(
    cases.map(([path, text], index) => [`case${index}/${path}`, text]),
  );
  const { output } = run(CHECK, ["."], "", repositoryWith(files));

  test.each(
    cases.map(([path, text, hit, clean], index) => [`case${index}/${path}`, text, hit, clean]),
  )("Markdown は全部の行、コードはコメントの行だけを検査する: %s %j", (path, _, hit, clean) => {
    for (const line of hit) expect(output).toContain(`${path}:${line}:`);
    for (const line of clean) expect(output).not.toContain(`${path}:${line}:`);
  });
});

describe("コミットメッセージの検査", () => {
  test("訳語と比喩の語を、ファイルの行番号と一緒に表示する", () => {
    const result = messageCheck("# コメントの行\nfix: 呼び手に結果を返す\n");

    expect(result.status).toBe(1);
    expect(result.output).toContain("2行目: 「呼び手」");
  });

  test.each([
    ["B", "桶"],
    ["C", "正本"],
    ["E", "橋渡し"],
    ["F", "substrate"],
    ["G", "市場規模"],
    ["H", "プロファイル"],
  ])("分類 %s の語を検出する: %s", (_, word) => {
    expect(messageCheck(`docs: ${word} を記載する\n`).status).toBe(1);
  });

  test.each([
    ["話し言葉の動詞（分類 D）", "fix: 表示を直す\n"],
    ["`#` で開始する行", "fix: 表示を修正する\n# 呼び手\n"],
    ["かぎ括弧で囲んだ語", "docs: 「呼び手」を使用しない\n"],
    [
      "`git commit -v` の差分",
      "docs: 用語集\n# ------------------------ >8 ------------------------\n-呼び手\n",
    ],
    [
      "取り消すコミットの件名",
      'Revert "fix: 呼び手に結果を返す"\n\nThis reverts commit 0123456.\n',
    ],
    ["取り消しを取り消すコミットの件名", 'Reapply "fix: 呼び手に結果を返す"\n'],
    ["`fixup!` が統合する先のコミットの件名", "fixup! fix: 呼び手に結果を返す\n"],
    ["`squash!` が統合する先のコミットの件名", "squash! fix: 呼び手に結果を返す\n"],
    ["`amend!` が置き換える先のコミットの件名", "amend! fix: 呼び手に結果を返す\n"],
  ])("%s は検出しない", (_, message) => {
    expect(messageCheck(message).status).toBe(0);
  });

  test("ファイルの引数がない場合は、使用方法を表示して、終了コード 2 で終了する", () => {
    const result = run(MESSAGE_CHECK, []);

    expect(result.status).toBe(2);
    expect(result.output).toContain("使用方法:");
  });
});
