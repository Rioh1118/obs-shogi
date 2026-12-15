// 開発の語の綴り。コメントの検査（`commentReadability.test.ts`）、docs の検査（`devVocabulary.test.ts`）、
// コミット本文の検査（`scripts/check-commit-message.mjs`）が同じ綴りを使う。
// 語の定義と理由は `CONTEXT.md` の「開発」の表、根拠は `research/dev-terms/`
import { METAPHOR } from "./metaphorTerms.ts";

interface DevTerm {
  pattern: RegExp;
  instead: string;
}

/**
 * 開発者の共通語を訳語や比喩に置き換えた語。どこにも残っていないので、見つけたら止める。
 * 1字の比喩は、同じ字を含む一般の語を前後の字で除く必要があるので `METAPHOR` が持つ
 */
export const RETIRED_DEV_TERMS = {
  確かめ: {
    pattern: /確かめ/u,
    instead: "テスト（合否を出す）・確認（人か AI が見る）・検査（コードが条件を見る）",
  },
  試験: { pattern: /試験/u, instead: "テスト" },
  呼び手: { pattern: /呼び手/u, instead: "呼び出し側" },
  頼み: { pattern: /頼み/u, instead: "リクエスト" },
  名簿: { pattern: /名簿/u, instead: "一覧・レジストリ" },
  関門: { pattern: /関門/u, instead: "ガード・ゲート" },
  腕: { pattern: /腕/u, instead: "マッチアーム" },
  取っ手: { pattern: /取っ手/u, instead: "ハンドル" },
  送る面: { pattern: /送る面/u, instead: "ハンドル" },
  落とす面: { pattern: /落とす面/u, instead: "ハンドル" },
  産地: {
    pattern: /産地/u,
    instead:
      "値がどこから来るかを、来る先の名前で書く（webview が送った値、エンジンが `id name` で返した名前、ファイルシステムのパス）",
  },
  ラチェット: {
    pattern: /ラチェット/u,
    instead: "件数の上限（`BASELINE` を超えたら落ちる）・ソースを走査するテスト・検査",
  },
  ratchet: { pattern: /ratchet/iu, instead: "件数の上限・ソースを走査するテスト・検査" },
  ハーネス: {
    pattern: /ハーネス/u,
    instead:
      "エージェント向けの手順（`.claude/skills`、`REVIEW.md`、`.claude/hooks`）・テストで部品を描く入れ物の役割の名前",
  },
  harness: {
    pattern: /harness/iu,
    instead: "エージェント向けの手順・テストで部品を描く入れ物の役割の名前",
  },
  土台: {
    pattern: /土台/u,
    instead: "指している物の名前（元にする設定、通知の仕組み、下のレイヤ、起点の手数）",
  },
  足場: { pattern: /足場/u, instead: "指している物の名前" },
} satisfies Record<string, DevTerm>;

/**
 * 意味が2つ以上に分かれていて、行ごとに読まないと置き換えられない語。件数の上限で止め、
 * 範囲ごとの整理で下げる。同じ字を含む一般の語は前後の字で除く
 */
export const SHRINKING_DEV_TERMS = {
  綴り: { pattern: /綴/u, instead: "指しているもの（識別子、文字列、名前）" },
  撃: { pattern: /(?<![攻爆砲衝狙目反])撃/u, instead: "送る・イベントを発行する" },
  握: { pattern: /(?<!把)握/u, instead: "保持する" },
  張る: {
    pattern: /(?<![主拡緊頑見出引っ])張[るっりられ]/u,
    instead: "購読する・設定する・有効にする",
  },
  名乗り: { pattern: /名乗/u, instead: "未定（USI の identify と、申告するが混ざっている）" },
  素通し: { pattern: /素通し/u, instead: "そのまま渡す・委譲する" },
  手放す: { pattern: /(?<!王)手放/u, instead: "解放する・ドロップする" },
  箱: {
    pattern: /(?<!駒)箱/u,
    instead:
      "CSS のボックスならボックス、画面の要素なら部品の名前（`Notice`、`InlineNotice`）か「表示」",
  },
} satisfies Record<string, DevTerm>;

/** 語に言及しているだけの部分。バッククォート、「」、コードの囲み */
const MENTIONS = /```[\s\S]*?```|`[^`\n]*`|「[^」\n]*」/gu;

/** 語そのものを指す引用を除く。語を直す文書やコミットが、直した語を書けるように */
export function withoutMentions(text: string): string {
  return text.replace(MENTIONS, (mention) => mention.replace(/[^\n]/g, ""));
}

/** `text` に当たる語と、その代わりの語 */
export function termsIn(text: string, terms: Record<string, DevTerm>): [string, DevTerm][] {
  return Object.entries(terms).filter(([, term]) => term.pattern.test(text));
}

/** git が本文の下に付ける注釈と差分。`commit -v` の差分はこの行より下に付く */
const SCISSORS = "# ------------------------ >8 ------------------------";

/**
 * コミット本文の問題を、行ごとに `語 → 代わりの語` の形で返す。
 * 新しく書く文なので、件数の上限で見ている語も比喩も止める。`#` で始まる行は git の注釈なので読まない
 */
export function commitMessageProblems(message: string): string[] {
  const body = message.split(SCISSORS)[0];
  const problems: string[] = [];
  for (const line of body.split("\n")) {
    if (line.startsWith("#")) continue;
    const text = withoutMentions(line);
    for (const terms of [RETIRED_DEV_TERMS, SHRINKING_DEV_TERMS]) {
      for (const [name, term] of termsIn(text, terms)) {
        problems.push(`${name} → ${term.instead}: ${line}`);
      }
    }
    const metaphor = text.match(METAPHOR);
    if (metaphor) problems.push(`${metaphor[0]} → 指している実物の語: ${line}`);
  }
  return problems;
}
