// 使用方法: node scripts/check-commit-message.mjs <コミットメッセージのファイル>
// `simple-git-hooks` の `commit-msg` が実行する。話し言葉の動詞と名詞（分類 D）は検査しない。
import { readFileSync } from "node:fs";

import { hitsIn, loadTerms, withoutMentions } from "./check-prose-terms.mjs";

const SKIPPED_GROUP = "D";
// git commit -v は、この行の後に差分を記載する（git-commit(1) の --verbose）。
const SCISSORS = "# ------------------------ >8 ------------------------";
const QUOTES_EARLIER_SUBJECT = /^(?:Revert "|Reapply "|fixup! |squash! |amend! )/;

if (process.argv.length !== 3) {
  console.error("使用方法: node scripts/check-commit-message.mjs <コミットメッセージのファイル>");
  process.exit(2);
}

const [message] = readFileSync(process.argv[2], "utf8").split(SCISSORS);
const lines = withoutMentions(message)
  .split("\n")
  .map((text, index) => ({ number: index + 1, text }))
  .filter(({ text }) => !text.startsWith("#") && !QUOTES_EARLIER_SUBJECT.test(text));
const hits = hitsIn(
  lines,
  loadTerms().filter(({ group }) => group !== SKIPPED_GROUP),
);

if (hits.length > 0) {
  console.error("コミットメッセージに、用語集（CONTEXT.md）が使用しないと定めた語がある。");
  for (const hit of hits) {
    console.error(`  ${hit.number}行目: 「${hit.word}」。代わりに使用する語: ${hit.instead}`);
  }
  console.error("語そのものに言及する場合は、かぎ括弧または逆引用符で囲む。");
  process.exit(1);
}
