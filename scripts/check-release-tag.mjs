// リリースのタグが、どの OS でも束ねられる形かを見る（`release.yml` の `create-release`）。
// 規則は `src/__tests__/releaseTag.ts`。リリースを作る前に落とし、資産の欠けたリリースを公開しない
import { releaseTagProblem } from "../src/__tests__/releaseTag.ts";

const tag = process.argv[2] ?? "";
const problem = releaseTagProblem(tag);
if (problem) {
  console.error(`リリースのタグとして使えない: ${problem}`);
  console.error("リリースは作っていない。形は docs/RELEASE.md の「タグの制約」。");
  process.exit(1);
}
console.log(`${tag} はリリースのタグとして使える`);
