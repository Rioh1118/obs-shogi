// 使用方法: npm run ds:eval [-- --dry-run] [-- <`claude plugin eval` のオプション>]
// 最初に、ケースの `files/CLAUDE.md` を、`docs/consumer-claude-md.md` の `consumer-rules` の範囲の内容に書き換える。
// `--dry-run` は、API を呼び出さないで、評価のケースの形式と、正規表現の採点を検査する。
// 指定しない場合は `claude plugin eval` を実行する。API の利用料金が発生する。結果は `evals/results/` に保存する。

import { spawnSync } from 'node:child_process';
import { ROOT } from './lib/tokens.mjs';
import { checkEvals, syncCaseFiles, selfTestGraders } from './lib/evals.mjs';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');

syncCaseFiles();
const errors = checkEvals();
const selfTest = selfTestGraders();
console.log('ケースの形式と索引:', errors.length ? '✘' : '✔');
for (const e of errors) console.log('  -', e);
console.log('regex 採点の自己テスト（good で合格 / bad で不合格）:');
for (const r of selfTest) console.log(`  ${r.ok ? '✔' : '✘'} ${r.id}  good=${r.good ? '合格' : '不合格'} bad=${r.bad ? '合格' : '不合格'}`);
const bad = errors.length > 0 || selfTest.some((r) => !r.ok);
if (dry || bad) process.exit(bad ? 1 : 0);

const passthrough = args.filter((a) => a !== '--dry-run');
const cmd = ['plugin', 'eval', '.', '--trust-plugin', '--scaffold', '--no-publish', '--allow-tools', 'Write,Edit,Bash', ...passthrough];
console.log(`\n$ claude ${cmd.join(' ')}`);
const r = spawnSync('claude', cmd, { cwd: ROOT, stdio: 'inherit' });
process.exit(r.status ?? 1);
