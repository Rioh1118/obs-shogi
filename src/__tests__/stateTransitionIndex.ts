import { readdirSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * `docs/state-transitions/` の索引が腐っていないかを見る検査の本体。
 * `stateTransitionIndex.test.ts` が個々の振る舞いを固定し、同じ関数を docs 全体に掛ける。
 *
 * 判定はこのモジュールだけが持つ。テスト側に同じ判定を書き写さないこと。写すと、
 * テストがコピーの方を叩き、出荷される検査に1本もテストが掛からない形になる。
 */

// 起点は `walk.ts` が決める。`process.cwd()` にすると、ランナーの起動場所が
// 別の作業ツリーだったときに違う木の docs を読む
const DOCS = join(REPO_ROOT, "docs");

/** 状態遷移表の置き場。索引（`README.md`）も表もここに並ぶ */
export const TABLES_DIR = join(DOCS, "state-transitions");

/** `TABLES_DIR` 直下のファイル名（`game.md` など） */
export const tables = () =>
  readdirSync(TABLES_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort();

/** `DOCS` からの相対パス（`state-transitions/game.md` など） */
export const markdownFiles = () =>
  readdirSync(DOCS, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".md"))
    .sort();

/** `DOCS` からの相対パスを絶対パスにする */
export const docsPath = (relative: string) => join(DOCS, relative);

/**
 * その行で「実在する表を未作成と書いている」名前を返す。
 *
 * 文（`。`）で区切ってから共起を見る。行ごと見ると
 * 「`search.md` は未作成。`game.md` は書けている」で落ちるが、区切れば落ちない。
 *
 * 表のセル（`|`）では区切らない。在庫表は名前と状態が別のセルにあり、
 * `| [game.md](game.md) | ❌ 未作成 |`（リンクを張ってから状態欄を直し忘れる）が
 * 実際の腐り方だから。同じ理由で、リンクになっている名前を除くのも駄目。
 */
export function staleUncreatedNames(line: string, exists: (name: string) => boolean): string[] {
  if (!line.includes("未作成")) return [];

  const out: string[] = [];
  for (const segment of line.split("。")) {
    if (!segment.includes("未作成")) continue;
    const names = new Set([...segment.matchAll(/([\w-]+\.md)/g)].map((m) => m[1] ?? ""));
    for (const name of names) if (exists(name)) out.push(name);
  }
  return out;
}

/**
 * 1つの文書の中で「実在する表を未作成と書いている」箇所を、1始まりの行番号とともに返す。
 *
 * **ここでフェンスを落としてはいけない。** 索引の階層図はコードフェンスの中にあり、
 * 名前はバッククォートもリンクも付かない裸で書かれる。
 *
 * ```
 * L1    ├─ search.md            （未作成）インデックスと検索セッション
 * ```
 *
 * 表を書いたあと在庫表の状態欄だけ直して階層図を消し忘れる、というのが実際の腐り方の
 * 1つなので、ほかの検査と同じく `stripFences` を通すと、検査は緑のまま見逃す。
 */
export function staleUncreatedInBody(
  body: string,
  exists: (name: string) => boolean,
): { line: number; name: string }[] {
  return body
    .split("\n")
    .flatMap((line, i) => staleUncreatedNames(line, exists).map((name) => ({ line: i + 1, name })));
}

/**
 * コードフェンスの**中身だけ**を返す（外と開閉の記号は空行にする）。
 * [`stripFences`] の裏返しで、走査は [`scanFences`] を共有する。
 *
 * 索引の階層図はフェンスの中にあり、そこが「新しい表をどこに置くか」を決める唯一の案内。
 * 在庫表だけを見る検査は、図から表が1本抜けても緑のまま通る。抜けた表は前例として
 * 参照されないので、同じ階層に置くべきものが別の場所へ散る。
 *
 * `info` を渡すと、その情報文字列で開いたフェンスだけを返す。**渡さないと
 * 説明のための例まで拾う** —— 例に名前が1つ出るだけで「図にある」と判定されてしまう。
 */
export function insideFences(body: string, info?: string): string {
  return scanFences(body)
    .map((l) => (l.kind === "inside" && (info === undefined || l.info === info) ? l.line : ""))
    .join("\n");
}

/**
 * コードフェンスの中身を落とす。中は説明のための例なので、項目としても摘要としても
 * 数えない。
 */
export function stripFences(body: string): string {
  return scanFences(body)
    .map((l) => (l.kind === "outside" ? l.line : ""))
    .join("\n");
}

type FenceLine = {
  line: string;
  kind: "outside" | "marker" | "inside";
  /** そのフェンスの情報文字列（```markdown の "markdown"）。中身と閉じ記号にだけ付く */
  info: string | null;
};

/**
 * 行ごとにフェンスの内外を判定する。**`stripFences` と `insideFences` の唯一の走査。**
 *
 * 2つに分けて書くと、片方だけが CommonMark の規則に追随して割れる。しかも割れ方は
 * 「フェンスを見ていない状態が緑で通る」側へ倒れるので、誰も気づかない。
 *
 * 閉じ記号は開きと同じ記号・同じ長さ以上のものだけ、という規則を行単位で見る。
 * 正規表現1本で済ませると、4連バッククォートで3連を囲んだ入れ子で外側の開きが内側の
 * 開きと対になり、**例として書いた行が本文として残る**。未閉じも同じ側に倒れる。
 *
 * **1行につき1要素を返す。** 呼ぶ側は行の位置で突き合わせる。
 */
function scanFences(body: string): FenceLine[] {
  let fence: { mark: string; indent: number; info: string } | null = null;
  const out: FenceLine[] = [];

  for (const line of body.split("\n")) {
    const m = /^( *)(`{3,}|~{3,})(.*)$/.exec(line);

    if (fence == null) {
      if (m) {
        fence = { mark: m[2]!, indent: m[1]!.length, info: m[3]!.trim() };
        out.push({ line, kind: "marker", info: fence.info });
        continue;
      }
      out.push({ line, kind: "outside", info: null });
      continue;
    }

    // CommonMark の閉じは開きに字下げを合わせなくてよいが、字下げは3スペースまで。
    // この範囲（3スペース）は両側とも狭めても広げても壊れる。狭めれば有効な閉じを取りこぼし、
    // 広げればフェンスの**中身**である字下げされたフェンスで閉じてしまう。
    // どちらもファイルの残り全部を飲み込む。
    // 包含ブロック（箇条書き）の字下げは追っていないので、開きの字下げで代用する。
    const closes =
      m != null &&
      m[2]![0] === fence.mark[0] &&
      m[2]!.length >= fence.mark.length &&
      m[1]!.length <= fence.indent + 3 &&
      !m[3]!.trim();

    out.push({ line, kind: closes ? "marker" : "inside", info: fence.info });
    if (closes) fence = null;
  }
  return out;
}

/**
 * 「埋まっていないセル」の節に挙がっている項目の数。
 *
 * **箇条書きと表の両方を数える。** 実際の表は両方の形で書かれていて
 * （`position-editor.md` は番号付き、`game-session.md` は表）、
 * 片方だけを数えると**書き方の違いを「1件も挙げていない」と読み違える**。
 *
 * 表は区切り行（`| --- |`）より後ろの行だけを数える。見出し行は項目ではない。
 * 散文だけの節は0件。
 */
export function unfilledCellCount(body: string): number {
  const lines = stripFences(body).split("\n");
  const start = lines.findIndex((l) => /^#{2,6}\s+.*埋まっていない/.test(l));
  if (start < 0) return 0;

  let n = 0;
  let inTableBody = false;

  for (const line of lines.slice(start + 1)) {
    if (/^#{2,6}\s/.test(line)) break;

    if (/^\s*\|[\s\-:|]+\|\s*$/.test(line)) {
      inTableBody = true;
      continue;
    }
    if (!line.trimStart().startsWith("|")) inTableBody = false;

    if (/^\s*(?:[-*]|\d+\.)\s+\S/.test(line)) n++;
    else if (inTableBody && line.trimStart().startsWith("|")) n++;
  }
  return n;
}

/**
 * 在庫表（`README.md`）が「まだ踏まれていない」と書いた表の名前。
 *
 * 摘要にそう書いておきながら本体の「埋まっていないセル」が空、という食い違いが
 * 実際に起きる。README だけ直して本体を直さない側にも、本体だけ直して README を
 * 直さない側にも倒れるので、対で見る。
 */
export function tablesClaimedUnverified(readme: string): string[] {
  const out: string[] = [];
  for (const line of stripFences(readme).split("\n")) {
    if (!line.startsWith("|")) continue;
    if (!/未検証|踏まれていない/.test(line)) continue;
    for (const m of line.matchAll(/\[([\w-]+\.md)\]/g)) out.push(m[1]!);
  }
  return out;
}
