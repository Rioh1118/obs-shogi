import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brokenLinks, brokenReferences, type MarkdownFile } from "@/__tests__/markdownLinks";
import { REPO_ROOT } from "@/__tests__/walk";
import {
  docsPath,
  insideFences,
  markdownFiles,
  staleUncreatedInBody,
  staleUncreatedNames,
  stripFences,
  unfilledCellCount,
  tablesClaimedUnverified,
  TABLES_DIR,
  tables,
} from "@/__tests__/stateTransitionIndex";

/**
 * `docs/state-transitions/README.md` は在庫の一覧を兼ねていて、「未作成を消さないこと」と
 * 宣言している。索引と実在するファイルがずれると、次に書く人が既存の表に気づかず
 * 重複した表を作る。ずれ方は3つあり、それぞれ別のテストで見る。
 */
const docs = (): MarkdownFile[] =>
  markdownFiles().map((file) => ({
    path: docsPath(file),
    value: readFileSync(docsPath(file), "utf8"),
  }));

describe("状態遷移表の索引", () => {
  test("README がすべての表を列挙している", () => {
    const files = tables().filter((f) => f !== "README.md");
    const readme = readFileSync(join(TABLES_DIR, "README.md"), "utf8");

    const missing = files.filter((f) => !readme.includes(`(${f})`));
    expect(missing).toEqual([]);
  });

  /**
   * 在庫表と階層図は別々に腐る。図は「新しい表をどこに置くか」を決める唯一の案内なので、
   * 抜けた表は前例として参照されず、同じ階層に置くべきものが別の場所へ散る。
   */
  test("README の階層図がすべての表を挙げている", () => {
    const files = tables().filter((f) => f !== "README.md");
    // 図は `text` で開いたフェンス。規約の節の `markdown` の例まで読むと、
    // 例に名前が1つ出るだけで「図にある」と判定される
    const figure = insideFences(readFileSync(join(TABLES_DIR, "README.md"), "utf8"), "text");
    // **名前の集合で比べる。** 部分一致だと `view.md` が `position-search-view.md` に
    // 当たって、図に1文字も書いていない表が素通りする
    const named = new Set([...figure.matchAll(/[\w-]+\.md/g)].map((m) => m[0]));

    const missing = files.filter((f) => !named.has(f));
    expect(missing, ["階層図に無い表:", ...missing].join("\n")).toEqual([]);
  });

  /** 判定は remark-validate-links が持つ（`markdownLinks.ts`） */
  test("docs の中の相対リンクが実在するファイルと見出しを指す", async () => {
    const broken = await brokenLinks(docs(), REPO_ROOT);
    expect(broken, ["docs のリンクが切れている:", ...broken].join("\n")).toEqual([]);
  });

  /**
   * 参照リンクは定義が離れて置かれるので、片方だけ消してもエラーにならない。
   * 判定は markdownlint の MD052・MD053 が持つ（`markdownLinks.ts`）。
   */
  test("参照リンクの使用と定義が対応している", async () => {
    const broken = await brokenReferences(docs());
    expect(
      broken,
      ["参照リンクが繋がっていない（定義の無い参照か、使われていない定義）:", ...broken].join("\n"),
    ).toEqual([]);
  });

  /**
   * 表を書いたあと、他の表や索引に残った「未作成」を消し忘れる。書き方は階層図・在庫表・
   * 本文中の3通りある。判定は `staleUncreatedNames` が持つ。
   */
  test("実在する表を「未作成」と書いている行が無い", () => {
    const exists = (name: string) => existsSync(join(TABLES_DIR, name));

    const stale = tables().flatMap((file) =>
      staleUncreatedInBody(readFileSync(join(TABLES_DIR, file), "utf8"), exists).map(
        (hit) => `${file}:${hit.line}  ${hit.name}`,
      ),
    );

    expect(stale, ["実在する表を未作成と書いている:", ...stale].join("\n")).toEqual([]);
  });
});

describe("staleUncreatedNames", () => {
  // 在庫表の腐り方は「リンクを張ってから状態欄を直し忘れる」なので、リンク形も拾う。
  // 一方で、1行に未作成のものと書けたものを並べただけでは落ちてはいけない。
  const exists = (name: string) => name === "game.md";

  test.each([
    ["| [game.md](game.md) | ❌ 未作成 | L1 |", ["game.md"]],
    ["| `game.md` | ❌ 未作成 | L1 |", ["game.md"]],
    ["…は [game.md](game.md)（未作成）が持つ。", ["game.md"]],
    ["`search.md` は未作成。`game.md` は書けている", []],
    ["| `search.md` | ❌ 未作成 | まだ |", []],
  ])("%s", (line, expected) => {
    expect(staleUncreatedNames(line, exists)).toEqual(expected);
  });
});

describe("brokenLinks", () => {
  // 例はディスクに置かない。集合に無いリンク先は道具がディスクを見るので、ルートは実在しない場所にする
  const ROOT = "/nonexistent-docs";
  const OTHER: MarkdownFile = { path: `${ROOT}/b.md`, value: "# 相手の見出し\n" };
  const find = async (value: string) =>
    (await brokenLinks([{ path: `${ROOT}/a.md`, value }, OTHER], ROOT)).map((line) =>
      line.replace(/^.*?:\d+ {2}/, ""),
    );

  test("フェンスの中のリンクは解決しない", async () => {
    // 「存在しないファイルを指す例」を docs に書けなくなる。
    expect(await find("```\n[例](nope.md)\n```\n")).toEqual([]);
  });

  test("http と mailto は見ない", async () => {
    expect(await find("[外](https://example.com/x.md) [宛](mailto:a@example.com)\n")).toEqual([]);
  });

  test("空パスは自分自身の見出しを指す", async () => {
    expect(await find("# 自分の見出し\n\n[こ](#自分の見出し)\n[ど](#無い見出し)\n")).toEqual([
      "Cannot find heading for `#無い見出し`",
    ]);
  });

  test("行き先が無ければファイルが無いと返す", async () => {
    expect(await find("[無](nope.md)\n")).toEqual(["Cannot find file `nope.md`"]);
  });

  test("他の文書の見出しまで解決する", async () => {
    expect(await find("[隣](b.md#相手の見出し)\n[隣](b.md#無い見出し)\n")).toEqual([
      "Cannot find heading for `#無い見出し` in `b.md`",
    ]);
  });

  // GitHub のアンカーと1文字ずれると、GitHub で飛べるリンクを落とす
  test.each([
    [
      "書き込み — 7経路のうち3経路が先の計画を捨てる",
      "書き込み--7経路のうち3経路が先の計画を捨てる",
    ],
    ["読み手 — 6箇所。捨てるのは2箇所だけ", "読み手--6箇所捨てるのは2箇所だけ"],
    ["`set_error` の置き場", "set_error-の置き場"],
    ["2つの値", "2つの値"],
  ])("見出し %s へは #%s で飛べる", async (heading, slug) => {
    expect(await find(`## ${heading}\n\n[こ](#${slug})\n`)).toEqual([]);
  });

  test("同じ見出しが2度目に出たら連番が付く", async () => {
    expect(await find("# 表\n\n## 表\n\n### 表\n\n[a](#表) [b](#表-1) [c](#表-2)\n")).toEqual([]);
  });

  test("フェンスの中の見出しはアンカーにならない", async () => {
    // 例として書いた見出しを数えると、そこへのリンクが「見出しがある」と通ってしまう。
    expect(await find("```\n# 例\n```\n\n# 本物\n\n[a](#例) [b](#本物)\n")).toEqual([
      "Cannot find heading for `#例`",
    ]);
  });

  test("入れ子のフェンスの中は見ず、外は見る", async () => {
    expect(await find("````markdown\n```\n[例](nope.md)\n```\n````\n\n[本物](real.md)\n")).toEqual([
      "Cannot find file `real.md`",
    ]);
  });
});

describe("brokenReferences", () => {
  const DEF = "[sh]: https://example.com/a.ts\n";
  const find = async (value: string) =>
    (await brokenReferences([{ path: "a.md", value }])).map((line) => /（(.*)）$/.exec(line)?.[1]);

  test("定義のある参照は返さない", async () => {
    expect(await find(`[表示][sh]\n\n${DEF}`)).toEqual([]);
  });

  test("定義の無い参照を返す", async () => {
    expect(await find("[表示][sh]\n")).toEqual([
      'Missing link or image reference definition: "sh"',
    ]);
  });

  // 表の行を消したときに定義だけが残る。残った定義は、次に同じラベルを別の意味で使った人を誤った URL へ送る
  test("使われていない定義を返す", async () => {
    expect(await find(DEF)).toEqual(['Unused link or image reference definition: "sh"']);
  });

  // CommonMark はラベルの大小文字を同一視する。ここで割ると、描画されるのに落ちる
  test("ラベルの大小文字は同一視する", async () => {
    expect(await find(`[表示][SH]\n\n${DEF}`)).toEqual([]);
  });

  test("省略形は表示そのものがラベル", async () => {
    expect(await find(`[sh][]\n\n${DEF}`)).toEqual([]);
  });

  // 同じ出典を2度目に引く人が最も自然に書く形。数えないと定義が「使われていない」になり、
  // その案内どおり定義を消すと1度目のリンクが地の文に落ちる
  test("ラベル単体も使用として数える", async () => {
    expect(await find(`本文 [sh] を見る\n\n${DEF}`)).toEqual([]);
  });

  // 裸の角括弧は地の文にも出る。全部拾うと docs が書けなくなる
  test("定義の無いラベル単体は数えない", async () => {
    expect(await find("本文 [まだ書いていない] を見る\n")).toEqual([]);
  });

  test("2連バッククォートの行内コードは数えない", async () => {
    expect(await find("パターンは ``x-[a][b]`` 。\n")).toEqual([]);
  });

  test("閉じない角括弧が後続行の定義を飲み込まない", async () => {
    expect(await find(`本文に [ が1つ\n\n${DEF}\n\n[表示][sh]\n`)).toEqual([]);
  });

  // 規約の書き方を例として載せる文書がある。例まで解決すると規約が書けなくなる
  test("フェンスの中の例は数えない", async () => {
    expect(await find("```markdown\n[表示][sh]\n\n[sh]: https://x/\n```\n")).toEqual([]);
  });

  // 命名パターン（`ObsShogi-v[version]-[arch][setup]`）が `[…][…]` の形を踏む
  test("行内コードの中は数えない", async () => {
    expect(await find("パターンは `x-[arch][setup][ext]`。\n")).toEqual([]);
  });

  test("行内コードを落とした跡で参照リンクが生まれない", async () => {
    expect(await find("[表示]`x`[別]\n")).toEqual([]);
  });
});

describe("insideFences", () => {
  const BODY = ["外の行", "```text", "図の行", "```", "外", "```markdown", "例の行", "```"].join(
    "\n",
  );

  test("フェンスの外と開閉の記号を落とす", () => {
    expect(insideFences(BODY).split("\n").filter(Boolean)).toEqual(["図の行", "例の行"]);
  });

  // 例に名前が1つ出るだけで「図にある」と判定されるのを防ぐ
  test("情報文字列でフェンスを選べる", () => {
    expect(insideFences(BODY, "text").split("\n").filter(Boolean)).toEqual(["図の行"]);
    expect(insideFences(BODY, "markdown").split("\n").filter(Boolean)).toEqual(["例の行"]);
  });

  // 行の位置で突き合わせる呼び出し側が居るので、行数は入力と同じでなければならない
  test("行数を変えない", () => {
    expect(insideFences(BODY).split("\n")).toHaveLength(BODY.split("\n").length);
    expect(stripFences(BODY).split("\n")).toHaveLength(BODY.split("\n").length);
  });

  test("未閉じのフェンスは残り全部を中身として扱う", () => {
    expect(insideFences("外\n```\n中\n").split("\n").filter(Boolean)).toEqual(["中"]);
  });
});

describe("staleUncreatedInBody", () => {
  const exists = (name: string) => name === "game.md";

  test("フェンスの中の階層図でも、罫線付きの裸のファイル名を拾う", () => {
    // 索引の階層図はフェンスの中にあり、名前は裸で書かれる。ここでフェンスを落とすと
    // 「在庫表の状態欄だけ直して階層図を消し忘れる」という腐り方を見逃す。
    const body = [
      "# 索引",
      "",
      "```",
      "L1    ├─ game.md              （未作成）棋譜の読み込み・移動・編集",
      "      └─ search.md            （未作成）インデックスと検索セッション",
      "```",
    ].join("\n");

    expect(staleUncreatedInBody(body, exists)).toEqual([{ line: 4, name: "game.md" }]);
  });
});

describe("stripFences", () => {
  test("入れ子のフェンスを外側で閉じる", () => {
    const body = [
      "````markdown",
      "```",
      "[例](nope.md)",
      "```",
      "````",
      "",
      "[本物](real.md)",
    ].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("開きより長い閉じでも閉じる", () => {
    const body = ["```", "[例](nope.md)", "`````", "", "[本物](real.md)"].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("情報文字列の付いた行は閉じない", () => {
    // 閉じに情報文字列は書けないので、これは中身の一部。閉じと見なすと、
    // 続く例が本文として漏れる。
    const body = ["```", "```js", "[例](nope.md)", "```", "", "[本物](real.md)"].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("記号の違うフェンスでは閉じない", () => {
    const body = [
      "```",
      "[例](nope.md)",
      "~~~",
      "[例2](nope2.md)",
      "```",
      "",
      "[本物](real.md)",
    ].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).not.toContain("nope2.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("閉じていないフェンスは末尾まで飲み込む", () => {
    expect(stripFences("```\n[例](nope.md)\n")).not.toContain("nope.md");
  });

  test("開きより浅い閉じでも閉じる", () => {
    // CommonMark は閉じの字下げを開きに一致させることを求めない。
    // 一致を要求すると、この形でファイルの残り全部を飲み込む。
    const body = ["   ```", "[例](nope.md)", "```", "", "[本物](real.md)"].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("閉じが3スペースまで字下げされていても閉じる", () => {
    // 字下げの範囲を狭める向きの変更も、有効な閉じを取りこぼしてファイルの残りを飲み込む側に倒れる。
    const body = ["```", "[例](nope.md)", "   ```", "", "[本物](real.md)"].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("箇条書きが字下げ不足で終わる形では、閉じの扱いが CommonMark と食い違う", () => {
    // CommonMark では列0の ``` は閉じではない。字下げ不足でリスト項目が終わり、
    // そこでフェンスも終わり、列0の ``` が**新しい開き**になるので real.md は
    // コードブロックの中に入る。包含ブロックの字下げを追っていないのでそうならない。
    //
    // 食い違いは誤検知の側に倒れる。実在しないリンクを見に行って落ちるだけで、
    // 検査が黙って盲になる側ではないので、この形のためだけに包含ブロックは追わない。
    const body = ["- 例:", "", "    ```", "    [例](nope.md)", "```", "", "[本物](real.md)"].join(
      "\n",
    );

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("フェンスの中の字下げされたフェンスでは閉じない", () => {
    // 箇条書きの中のフェンスの書き方を、markdown フェンスで囲んで説明する形。
    // 字下げ幅に上限を置かないと4行目が閉じになり、中身が本文として漏れたうえで
    // 本物の閉じが新しい開きになり、そのファイルの残り全部を飲み込む。
    const body = [
      "```markdown",
      "- 例:",
      "",
      "    ```",
      "    [例](nope.md)",
      "```",
      "",
      "[本物](real.md)",
    ].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });

  test("箇条書きの中の字下げフェンスも落とす", () => {
    const body = [
      "- 例:",
      "",
      "    ```",
      "    [例](nope.md)",
      "    ```",
      "",
      "[本物](real.md)",
    ].join("\n");

    expect(stripFences(body)).not.toContain("nope.md");
    expect(stripFences(body)).toContain("real.md");
  });
});

describe("在庫表の摘要と本体の対応", () => {
  test("「未検証」と書いた表は、埋まっていないセルを挙げている", () => {
    const readme = readFileSync(join(TABLES_DIR, "README.md"), "utf8");
    const claimed = tablesClaimedUnverified(readme);

    // 摘要を1つも読めていないと、この検査は何も見ずに緑になる
    expect(claimed.length).toBeGreaterThan(0);

    const offenders = claimed.filter(
      (name) => unfilledCellCount(readFileSync(join(TABLES_DIR, name), "utf8")) === 0,
    );

    expect(
      offenders,
      [
        "在庫表の摘要は「未検証」と言っているのに、本体が1件も挙げていない:",
        ...offenders,
        "",
        "README だけ直して本体を直さない形。どちらが正かは書いた人にしか分からない。",
      ].join("\n"),
    ).toEqual([]);
  });
});

describe("unfilledCellCount", () => {
  test("箇条書きを数える", () => {
    const body = ["## 埋まっていないセル", "", "- あ", "- い", "", "## 次", "", "- う"].join("\n");
    expect(unfilledCellCount(body)).toBe(2);
  });

  test("番号付きも数える", () => {
    expect(unfilledCellCount(["## 埋まっていないセル", "", "1. あ", "2. い"].join("\n"))).toBe(2);
  });

  test("表で書いてあっても数える", () => {
    // 箇条書きだけを数えると、表で書いた節を「1件も挙げていない」と読み違える
    const body = [
      "## 埋まっていないセル",
      "",
      "| セル | 状態 |",
      "| --- | --- |",
      "| あ | 未検証 |",
      "| い | 未検証 |",
      "",
      "## 次",
    ].join("\n");
    expect(unfilledCellCount(body)).toBe(2);
  });

  test("表の見出し行は項目に数えない", () => {
    const body = ["## 埋まっていないセル", "", "| セル | 状態 |", "| --- | --- |"].join("\n");
    expect(unfilledCellCount(body)).toBe(0);
  });

  test("散文だけの節は0", () => {
    expect(unfilledCellCount(["## 埋まっていないセル", "", "無い。"].join("\n"))).toBe(0);
  });

  test("節が無ければ0", () => {
    expect(unfilledCellCount("## 状態\n\n- あ")).toBe(0);
  });
});

describe("tablesClaimedUnverified", () => {
  test("摘要に未検証を含む行の表を返す", () => {
    const readme = [
      "| [a.md](a.md) | ✅ | 全部踏んである |",
      "| [b.md](b.md) | ✅ | **一部は未検証** |",
      "| [c.md](c.md) | ✅ | まだ1つも踏まれていない |",
    ].join("\n");
    expect(tablesClaimedUnverified(readme)).toEqual(["b.md", "c.md"]);
  });

  test("表の行以外は見ない", () => {
    expect(tablesClaimedUnverified("記号の無いセルが未検証の経路。[a.md](a.md)")).toEqual([]);
  });
});
