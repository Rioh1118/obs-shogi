import { readFileSync } from "node:fs";
import { relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, rustRoots, sourceFiles, tsFiles } from "@/__tests__/walk";

const SPELLINGS: Record<string, RegExp> = {
  解析: /解析/,
  取得中: /取得中/,
  受信中: /受信中/,
  読んでいます: /読んでいます/,
  // 「索引に入れる」「入れ替える」は、文字を入力する意味ではない。
  入れる: /(名前|数値?|文字)(を|で)入れ|(どれか|いずれか)を入れ/,
  // 「駒を打つ」は将棋の用語である。
  打つ: /(文字|名前|数値?)を打/,
  記入する: /記入/,
  // 用語集が禁止するのは、操作を依頼する文だけである。
  選ぶ: /選(んでください|び直してください|ぶこと|び直すこと|ぶか、)/,
  確かめる: /確かめ/,
  登録: /登録/,
  クリックする: /クリック/,
  起動し直す: /起動し直/,
  起こし直す: /起こし直/,
  // 「棋譜を開き直す」は、アプリを起動し直す意味ではない。
  アプリを開き直す: /アプリを開き直/,
  再試行: /再試行/,
  リトライ: /リトライ/,
  ロード: /(?<!ダウン|アップ)ロード/,
  読込: /読込/,
  探す: /探(す|し|せ)/,
  スキャン: /スキャン/,
  再スキャン: /再スキャン/,
  探し直す: /探し直/,
  破棄: /破棄/,
  やめる: /やめ(る|た|ま)/,
  // 「行き止まり」は定跡の用語である。
  止める: /(?<!行き)止(め|ま)/,
  停止する: /停止/,
  // 「取り消す」は使用する語である。
  消す: /(?<!取り)消(す|し|え)/,
  // 「除外する」は別の語である。
  外す: /(?<!除)外(す|し)/,
  元に戻す: /元に戻して/,
  作る: /(?<![操動])作(る|っ|り|れ|ら)/,
  新規作成: /新規作成/,
  // 「足りない」は別の語である。
  足す: /足(す|し|さ)/,
  // ボタン、見出し、バッジの文言だけを対象にする。文の中の「名前に変えて」は使用してよい。
  変える: /^(キーを)?変え(る|た|たものだけ|た値だけ)$/,
  既定: /既定/,
  デフォルト: /デフォルト/,
  // 場所ではなく、パスの文字列を指す文言は、`EXCEPTIONS` に記載する。
  パス: /パス(?!ワード)/,
  "AI ルート": /AI ?ルート/,
  "AI のフォルダ": /AI ?のフォルダ/,
  "AI の置き場": /AI ?の置き場/,
  "AI ライブラリ": /AI ?ライブラリ/,
  "AI フォルダ": /AI ?フォルダ/,
  "AI 名": /AI ?名/,
  検出されたAI: /検出された ?AI/,
  オプション: /オプション/,
  プリファレンス: /プリファレンス/,
  ディレクトリ: /ディレクトリ/,
  フォルダー: /フォルダー/,
  保存先フォルダ: /保存先フォルダ/,
  記録先: /記録先/,
  最近の場所: /最近の場所/,
  フォーマット: /フォーマット/,
  ルート: /ルート/,
  ルートディレクトリ: /ルートディレクトリ/,
  // 「候補手の数」「手数」は使用する語である。
  付箋: /付箋/,
  // 「リリースノート」は別の語である。
  ノート: /(?<!リリース)ノート/,
  数: /数(を|で)入力/,
  数字: /数字/,
  プロセス: /プロセス/,
  止める条件: /止める条件/,
  ベストムーブ: /ベストムーブ/,
  MultiPV: /MultiPV/,
  PV: /\bPV\b/,
  スコア: /スコア/,
  深度: /深度/,
  探索局面: /探索局面/,
  局面数: /局面数/,
  解析モード: /解析モード/,
  // 終局の理由の「詰み」は使用する語なので、機能の名前だけを対象にする。
  詰み: /詰み(検索|機能)/,
  エンジンの設定: /エンジンの設定/,
  エンジン管理: /エンジン管理/,
  詳細設定: /詳細設定/,
  // `eval/` と `<名前>/eval` はフォルダのパスである。
  eval: /(?<![/\w])eval\b(?!\/)/,
  // `BookFile` は USI のオプションの名前である。
  ブック: /ブック|\bBook\b/,
  初期局面: /初期局面/,
  黒: /黒(番|の手番)/,
  白: /白(番|の手番)/,
};

const EXCEPTIONS: ReadonlyArray<{ word: string; file: string; text: string; why: string }> = [
  ...["engineNotices.ts:のパスに", "EngineOptionInput.tsx:欄にパスを", "RowMenu.tsx:パスをコピー"]
    .concat(["WorkspaceRootSection.tsx:パスをコピー", "FolderActions.tsx:パスをコピー"])
    .concat(["open.rs:定跡のパスが空", "open.rs:定跡のパスに", "open.rs:定跡のパスが絶対パス"])
    .map((spot) => {
      const [file, text] = spot.split(":");
      return { word: "パス", file, text, why: "場所でなく文字そのものを指す。表が許す使い方" };
    }),
  {
    word: "MultiPV",
    file: "multiPv.ts",
    text: "MultiPV",
    why: "エンジンへ送る名前。画面の語でない",
  },
  {
    word: "MultiPV",
    file: "engines.rs",
    text: "MultiPV",
    why: "対局のエンジンへ送る名前。画面の語でない",
  },
  {
    word: "MultiPV",
    file: "option_labels.rs",
    text: "MultiPV",
    why: "エンジンの名前を引く鍵。画面の語は隣の列",
  },
  { word: "eval", file: "fileChoices.ts", text: "eval", why: "コードの種類の綴り" },
  { word: "eval", file: "file_kinds.rs", text: "eval", why: "フォルダの綴り" },
  {
    word: "局面数",
    file: "BookStatus.tsx",
    text: "局面数は",
    why: "定跡に載っている局面の数で、探索の語ではない",
  },
];

function bannedWords(): string[] {
  const doc = readFileSync(`${REPO_ROOT}/design-system/design_system/content/glossary.md`, "utf8");
  const lines = doc.split("\n");
  const words = lines.flatMap((line, i) => {
    if (!/^\|.*使わない語\s*\|$/.test(line)) return [];
    const rows = lines.slice(i + 2);
    const end = rows.findIndex((row) => !row.startsWith("|"));
    return rows.slice(0, end).flatMap((row) => {
      const cells = row.split("|").map((cell) => cell.trim());
      return cells[cells.length - 2].split("、");
    });
  });
  return [
    ...new Set(
      words.map((word) => word.replace(/（.*$/, "").replace(/`/g, "").trim()).filter(isWord),
    ),
  ];
}

function isWord(word: string): boolean {
  return word !== "" && word !== "—";
}

function rustFiles(): string[] {
  return rustRoots()
    .flatMap((root) => sourceFiles(root))
    .filter((f) => f.endsWith(".rs") && !/test-support|\/tests?\.rs$|\/tests\//.test(f));
}

function tsScreenStrings(file: string): string[] {
  const body = readFileSync(file, "utf8");
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isCallExpression(node) && node.expression.getText(source).startsWith("console.")) return;
    const isText =
      ts.isStringLiteralLike(node) ||
      ts.isJsxText(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node);
    if (isText) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function tsButtonLabels(file: string): string[] {
  const body = readFileSync(file, "utf8");
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const texts = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) found.push(node.text.trim());
    ts.forEachChild(node, texts);
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isJsxElement(node) &&
      /^(Button|button)$/.test(node.openingElement.tagName.getText(source))
    ) {
      node.children.forEach(texts);
    }
    if (
      ts.isJsxAttribute(node) &&
      node.initializer &&
      /(^l|L)abel$/.test(node.name.getText(source))
    ) {
      texts(node.initializer);
    }
    if (ts.isPropertyAssignment(node) && /(^l|L)abel$/.test(node.name.getText(source))) {
      texts(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function noticeTitles(file: string): string[] {
  const body = readFileSync(file, "utf8");
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, kind);
  const constants = new Map<string, ts.Expression>();
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      constants.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  const textOf = (expr: ts.Expression | undefined): string[] => {
    if (!expr) return [];
    if (ts.isIdentifier(expr)) return textOf(constants.get(expr.text));
    if (ts.isStringLiteralLike(expr)) return [expr.text];
    if (ts.isTemplateExpression(expr))
      return [expr.templateSpans[expr.templateSpans.length - 1].literal.text];
    if (ts.isJsxExpression(expr)) return textOf(expr.expression);
    return [];
  };
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const named = (name: string) =>
        node.properties.find(
          (p): p is ts.PropertyAssignment =>
            ts.isPropertyAssignment(p) && p.name.getText(source) === name,
        );
      if (!named("subtitle")) found.push(...textOf(named("title")?.initializer));
    }
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText(source) === "title" &&
      /^<(NoticeBand|InlineNotice)\b/.test(node.parent.parent.getText(source))
    ) {
      found.push(...textOf(node.initializer as ts.Expression | undefined));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const RUST_TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'"'|r#*"[\s\S]*?"#*|"(?:[^"\\]|\\[\s\S])*"/g;

const RUST_NOT_SCREEN =
  /(?:expect|panic!|unreachable!|assert\w*!|debug_assert\w*!|\b(?:log::)?(?:trace|debug|info|warn|error)!|e?println!)\s*\(\s*$|must_use\s*=\s*$/;

function rustScreenStrings(body: string): string[] {
  const start = body.search(/#\[cfg\(test\)\]\s*(pub(\(\w+\))?\s+)?mod\b/);
  const code = start >= 0 ? body.slice(0, start) : body;
  return [...code.matchAll(RUST_TOKEN)]
    .filter((m) => m[0].startsWith('"'))
    .filter((m) => !RUST_NOT_SCREEN.test(code.slice(Math.max(0, m.index - 40), m.index)))
    .map((m) => m[0].slice(1, -1).replace(/\\\n\s*/g, ""))
    .filter((text) => !text.startsWith("["));
}

function offenses(texts: string[], rel: string): string[] {
  return texts.flatMap((text) =>
    Object.entries(SPELLINGS)
      .filter(([, spelling]) => spelling.test(text))
      .filter(
        ([word]) =>
          !EXCEPTIONS.some((e) => e.word === word && rel.endsWith(e.file) && text.includes(e.text)),
      )
      .map(([word]) => `${rel}: 「${word}」: ${text.replace(/\s+/g, " ")}`),
  );
}

describe("画面の文字列に使わない語を書かない", () => {
  it("表の語と綴りの一覧に過不足が無い", () => {
    const words = bannedWords();
    expect(words.length, "表から語を拾えていない").toBeGreaterThan(40);
    expect(words).toContain("解析");
    expect(Object.keys(SPELLINGS).sort()).toEqual([...words].sort());
  });

  it("TS と Rust の文字列に残っていない", () => {
    const files = tsFiles(SRC, { includeTests: false }).filter((f) => !/\.test\.tsx?$/.test(f));
    const rust = rustFiles();
    expect(files.length).toBeGreaterThan(100);
    expect(rust.length).toBeGreaterThan(50);
    const found = [
      ...files.flatMap((f) => offenses(tsScreenStrings(f), relative(REPO_ROOT, f))),
      ...rust.flatMap((f) =>
        offenses(rustScreenStrings(readFileSync(f, "utf8")), relative(REPO_ROOT, f)),
      ),
    ];
    expect(
      found,
      "`design-system/design_system/content/glossary.md` の表の左の語へ揃えること",
    ).toEqual([]);
  });

  it("失敗の文に「失敗しました」を使わない", () => {
    const files = tsFiles(SRC, { includeTests: false }).filter((f) => !/\.test\.tsx?$/.test(f));
    const texts = [
      ...files.flatMap((f) => tsScreenStrings(f).map((text) => [f, text])),
      ...rustFiles().flatMap((f) =>
        rustScreenStrings(readFileSync(f, "utf8")).map((text) => [f, text]),
      ),
    ];
    expect(texts.length).toBeGreaterThan(1000);
    const found = texts
      .filter(([, text]) => text.includes("失敗しました"))
      .map(([f, text]) => `${relative(REPO_ROOT, f)}: ${text}`);
    expect(found, "「〜できませんでした」と記載すること").toEqual([]);
  });

  it("Rust の画面の文を「〜すること」で終えない", () => {
    const texts = rustFiles().flatMap((f) =>
      rustScreenStrings(readFileSync(f, "utf8")).map((text) => [f, text]),
    );
    expect(texts.length).toBeGreaterThan(100);
    const found = texts
      .filter(([, text]) => /こと。?$/.test(text))
      .map(([f, text]) => `${relative(REPO_ROOT, f)}: ${text}`);
    expect(found, "「〜してください。」と記載すること").toEqual([]);
  });

  it("ボタンの語に「〜する」を付けない", () => {
    const files = tsFiles(SRC, { includeTests: false }).filter((f) => !/\.test\.tsx?$/.test(f));
    const found = files.flatMap((f) =>
      tsButtonLabels(f)
        // 「広くする」のような和語の動詞は対象にしない
        .filter((text) => text.endsWith("する") && !/[くにとを]する$/.test(text))
        .map((text) => `${relative(REPO_ROOT, f)}: ${text}`),
    );
    expect(
      found,
      "漢語のボタンは体言止めにすること（`design-system/design_system/content/voice-and-tone.md`「文の形」）",
    ).toEqual([]);
  });

  it("設定のタブは「設定」の「タブの名前」タブで指す", () => {
    const tabsSource = readFileSync(`${SRC}/features/settings/model/tabs.ts`, "utf8");
    const labels = [...tabsSource.matchAll(/label: "([^"]+)"/g)].map(([, label]) => label);
    expect(labels).toContain("エンジン");
    const files = tsFiles(SRC, { includeTests: false }).filter((f) => !/\.test\.tsx?$/.test(f));
    const found = files.flatMap((f) =>
      tsScreenStrings(f).flatMap((text) => {
        const rel = relative(REPO_ROOT, f);
        const loose = /(?<!システム)設定の「/.test(text) ? [`${rel}: 形: ${text}`] : [];
        const unknown = [...text.matchAll(/「設定」の「([^」]*)」(タブ)?/g)]
          .filter(([, label, tab]) => !labels.includes(label) || tab === undefined)
          .map(([hit]) => `${rel}: タブ: ${hit}`);
        return [...loose, ...unknown];
      }),
    );
    expect(
      found,
      `「設定」の「${labels[1]}」タブで〜 の形にし、名前は設定のタブ（${labels.join("・")}）から選ぶこと`,
    ).toEqual([]);
  });

  it("通知と帯の見出しに句点を付けない", () => {
    const files = tsFiles(SRC, { includeTests: false }).filter((f) => !/\.test\.tsx?$/.test(f));
    const found = files.flatMap((f) =>
      noticeTitles(f)
        .filter((text) => text.trimEnd().endsWith("。"))
        .map((text) => `${relative(REPO_ROOT, f)}: ${text}`),
    );
    expect(
      found,
      "見出しは状態の語として句点を打たない。文は本文（`text`・`body`）に書く。確認のダイアログ（`subtitle` を持つもの）は別",
    ).toEqual([]);
  });

  it("省略記号は `…` 1文字にする", () => {
    const files = tsFiles(SRC, { includeTests: false }).filter((f) => !/\.test\.tsx?$/.test(f));
    const found = files.flatMap((f) =>
      tsScreenStrings(f)
        .filter((text) => /[ぁ-んァ-ヶ一-龠]\.\.\./.test(text))
        .map((text) => `${relative(REPO_ROOT, f)}: ${text}`),
    );
    expect(found).toEqual([]);
  });

  it("例外はどれも現物に残っている", () => {
    const files = tsFiles(SRC, { includeTests: false });
    const texts = [
      ...files.flatMap(tsScreenStrings),
      ...rustFiles().flatMap((f) => rustScreenStrings(readFileSync(f, "utf8"))),
    ];
    const stale = EXCEPTIONS.filter((e) => !texts.some((text) => text.includes(e.text)));
    expect(stale, "消えた文の例外は外すこと").toEqual([]);
  });

  it("綴りの拾い方そのもの", () => {
    const hits = (text: string) =>
      Object.entries(SPELLINGS)
        .filter(([, s]) => s.test(text))
        .map(([w]) => w);
    expect(hits("行き止まり")).toEqual([]);
    expect(hits("待っている操作を取り消す")).toEqual([]);
    expect(hits("索引に入れられなかった棋譜")).toEqual([]);
    expect(hits("ダウンロード中…")).toEqual([]);
    expect(hits("選んでいるプリセット")).toEqual([]);
    expect(hits("<名前>/eval に nn.bin")).toEqual([]);
    expect(hits("<AI名>/eval に nn.bin")).toEqual(["AI 名"]);
    expect(hits("AI ライブラリ")).toEqual(["AI ライブラリ"]);
    expect(hits("読み筋の候補手の数")).toEqual([]);
    expect(hits("解析")).toEqual(["解析"]);
    expect(hits("権限を確かめてください")).toEqual(["確かめる"]);
    expect(hits("eval が未検出です")).toEqual(["eval"]);
    expect(hits("Book")).toEqual(["ブック"]);
    expect(hits("BookFile")).toEqual([]);
  });

  it("Rust の文字列の拾い方そのもの", () => {
    const body = [
      'let a = "画面の文"; // "コメント"',
      'let b = "続く\\',
      '    文";',
      'x.expect("開発者の文");',
      'log::warn!("ログの文");',
      'let c = "[build] ログのタグ";',
      "#[cfg(test)]",
      'mod tests { const D: &str = "テストの文"; }',
    ].join("\n");
    expect(rustScreenStrings(body)).toEqual(["画面の文", "続く文"]);
  });
});
