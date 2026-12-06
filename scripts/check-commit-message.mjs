// コミット本文が、開発の語を訳語や比喩に置き換えていないかを見る（simple-git-hooks の commit-msg）。
// 語の一覧はコメントと docs の検査と同じ `src/__tests__/devTerms.ts`。定義は `CONTEXT.md` の「開発」の表
import { readFileSync } from "node:fs";
import { commitMessageProblems } from "../src/__tests__/devTerms.ts";

const problems = commitMessageProblems(readFileSync(process.argv[2], "utf8"));
if (problems.length > 0) {
  console.error("コミット本文に、開発の語を置き換えた語がある（語 → 代わりの語: 行）:");
  for (const problem of problems) console.error(`  ${problem}`);
  console.error(
    "語そのものを指すなら「」かバッククォートで囲む。定義は CONTEXT.md の「開発」の表。",
  );
  process.exit(1);
}
