#!/usr/bin/env node
// 使用方法: node code-unchanged.mjs <基準のコミット>
// 基準のコミットから作業ツリーまでの `.ts`、`.tsx`、`.rs` の変更が、コメントと空白だけの場合は、終了コード0で終了する。
// コードの変更がある場合は1で終了する。一重引用符の文字列、Rust の生文字列リテラル、文字リテラルは
// 区別しないので、誤って判定する場合がある。コードの変更を検出しない場合もある。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const base = process.argv[2];
if (!base) {
  console.error("基点を渡すこと。例: node code-unchanged.mjs origin/main");
  process.exit(2);
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });

function stripComments(source) {
  let out = "";
  let at = 0;
  let quote = null;
  while (at < source.length) {
    const ch = source[at];
    if (quote) {
      out += ch;
      if (ch === "\\") {
        out += source[at + 1] ?? "";
        at += 2;
        continue;
      }
      if (ch === quote) quote = null;
      at += 1;
    } else if (ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      at += 1;
    } else if (source.startsWith("//", at)) {
      const end = source.indexOf("\n", at);
      at = end < 0 ? source.length : end;
    } else if (source.startsWith("/*", at)) {
      const end = source.indexOf("*/", at + 2);
      at = end < 0 ? source.length : end + 2;
    } else {
      out += ch;
      at += 1;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

const changed = git("diff", "--name-only", base, "--")
  .split("\n")
  .filter((path) => /\.(ts|tsx|rs)$/.test(path));
if (changed.length === 0) {
  console.error("対象のファイルが1本も無い。基点を確認すること");
  process.exit(2);
}

const differing = changed.filter((path) => {
  if (!existsSync(path)) return true;
  const before = git("show", `${base}:${path}`);
  return stripComments(before) !== stripComments(readFileSync(path, "utf8"));
});

console.log(`${changed.length} 本を比べた。コードの差があるのは ${differing.length} 本`);
for (const path of differing) console.log(`  ${path}`);
process.exit(differing.length === 0 ? 0 : 1);
