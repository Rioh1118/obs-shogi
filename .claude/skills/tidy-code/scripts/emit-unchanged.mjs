#!/usr/bin/env node
// 使用方法: node emit-unchanged.mjs <基準のコミット>
// 基準のコミットから作業ツリーまでの `.ts` と `.tsx` の変更が、型、コメント、空白だけの場合は、終了コード0で終了する。
// JavaScript に変換した結果が異なるファイル、または新しいファイルがある場合は、1で終了する。
// 削除したファイルは検査しない。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const base = process.argv[2];
if (!base) {
  console.error("基点を渡すこと。例: node emit-unchanged.mjs origin/main");
  process.exit(2);
}

const ts = createRequire(join(process.cwd(), "package.json"))("typescript");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });

function emit(source, path) {
  const { outputText } = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
      removeComments: true,
    },
  });
  return outputText.replace(/\s+/g, " ").trim();
}

const changed = git("diff", "--name-only", base, "--", "*.ts", "*.tsx")
  .split("\n")
  .filter((path) => path && existsSync(path));

function isNewFile(path) {
  try {
    execFileSync("git", ["cat-file", "-e", `${base}:${path}`], { stdio: "ignore" });
    return false;
  } catch {
    return true;
  }
}

let different = 0;
for (const path of changed) {
  if (isNewFile(path)) {
    console.log(`新規: ${path}`);
    different += 1;
    continue;
  }
  const before = git("show", `${base}:${path}`);
  if (emit(before, path) !== emit(readFileSync(path, "utf8"), path)) {
    console.log(`差あり: ${path}`);
    different += 1;
  }
}

console.log(`見た ${changed.length} 本、差 ${different} 本`);
process.exit(different > 0 ? 1 : 0);
