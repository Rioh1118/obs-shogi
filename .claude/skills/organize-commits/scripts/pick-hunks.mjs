#!/usr/bin/env node
// 使用方法:
//   node pick-hunks.mjs list <パッチ>                  hunk の番号と見出しの一覧を出力する
//   node pick-hunks.mjs pick <パッチ> <パス:1,3>...    指定した hunk だけのパッチを出力する
// 移動とバイナリのファイルのように、hunk がないファイルは、`<パス>:0` で指定する。
// 選択しなかった hunk がある場合は、後の hunk の開始の行の番号が一致しないことがある。`git apply --index --recount` で適用する。
import { readFileSync } from "node:fs";

const [command, patchPath, ...selectors] = process.argv.slice(2);
if (!["list", "pick"].includes(command) || !patchPath) {
  console.error("使い方: pick-hunks.mjs list <パッチ> | pick <パッチ> <path:1,3> ...");
  process.exit(2);
}

function parse(text) {
  const files = [];
  let file = null;
  let hunk = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      file = { path: line.split(" b/").pop(), header: [line], hunks: [] };
      hunk = null;
      files.push(file);
    } else if (line.startsWith("@@") && file) {
      hunk = [line];
      file.hunks.push(hunk);
    } else if (hunk) {
      hunk.push(line);
    } else if (file) {
      file.header.push(line);
    }
  }
  return files;
}

const files = parse(readFileSync(patchPath, "utf8"));

if (command === "list") {
  for (const file of files) {
    file.hunks.forEach((hunk, index) => console.log(`${file.path}:${index + 1}\t${hunk[0]}`));
    if (file.hunks.length === 0) console.log(`${file.path}:0\t（移動かバイナリ）`);
  }
  process.exit(0);
}

const output = [];
for (const selector of selectors) {
  const separator = selector.lastIndexOf(":");
  const path = selector.slice(0, separator);
  const file = files.find((candidate) => candidate.path === path);
  if (!file) {
    console.error(`パッチに無いファイル: ${path}`);
    process.exit(1);
  }
  output.push(...file.header);
  for (const number of selector
    .slice(separator + 1)
    .split(",")
    .map(Number)) {
    if (number === 0 && file.hunks.length === 0) continue;
    const hunk = file.hunks[number - 1];
    if (!hunk) {
      console.error(`無い hunk: ${path}:${number}`);
      process.exit(1);
    }
    output.push(...hunk.filter((line, index) => index < hunk.length - 1 || line !== ""));
  }
}
process.stdout.write(`${output.join("\n")}\n`);
