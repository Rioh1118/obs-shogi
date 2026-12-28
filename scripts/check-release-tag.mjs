// 使用方法: node scripts/check-release-tag.mjs <タグ>
// リリースのタグとして使用できない場合に、理由を標準エラー出力に出力して、終了コード1で終了する。
import { releaseTagProblem } from "../src/__tests__/releaseTag.ts";

const tag = process.argv[2] ?? "";
const problem = releaseTagProblem(tag);
if (problem) {
  console.error(`リリースのタグとして使えない: ${problem}`);
  console.error("リリースは作っていない。形は docs/RELEASE.md の「タグの制約」。");
  process.exit(1);
}
console.log(`${tag} はリリースのタグとして使える`);
