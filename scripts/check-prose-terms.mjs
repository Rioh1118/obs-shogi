// 使用方法: node scripts/check-prose-terms.mjs [--summary] (--all | --stdin | <パス>...)
// 終了コードは、使用しない語がない場合は 0、ある場合は 1、引数が誤っている場合と、検査できない場合は 2 である。
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { commentLines } from "./source-comments.mjs";

const SCRIPT = fileURLToPath(import.meta.url);
const TERMS_FILE = join(dirname(SCRIPT), "prose-terms.tsv");
const USAGE =
  "使用方法: node scripts/check-prose-terms.mjs [--summary] (--all | --stdin | <パス>...)";
const OPTIONS = ["--summary", "--all", "--stdin"];
const SKIPPED = [
  /^scripts\/license-texts\//,
  /^THIRD-PARTY-NOTICES\.md$/,
  /^LICENSE\.md$/,
  // デザインシステムのスキルの評価に入力する、利用者の依頼の例
  /^design-system\/evals\/[^/]+\/prompt\.md$/,
];
const MENTION = /```[\s\S]*?```|`[^`\n]*`|「(?:[^「」\n]|「[^「」\n]*」)*」/g;

/** @returns {{ group: string, word: string, pattern: RegExp, instead: string, example: string | undefined }[]} */
export function loadTerms() {
  return readFileSync(TERMS_FILE, "utf8")
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [group, word, pattern, instead, example] = line.split("\t");
      return { group, word, pattern: new RegExp(pattern), instead, example };
    });
}

/**
 * 逆引用符で囲んだ部分と、かぎ括弧で囲んだ部分を削除する。行の数は変更しない。
 *
 * チルダのフェンスと、字下げのコードブロックは削除しない。
 */
export function withoutMentions(text) {
  return text.replace(MENTION, (mention) => mention.replace(/[^\n]/g, ""));
}

/**
 * @returns {{ number: number, text: string }[] | null} 検査する行。Markdown は全部の行、コードはコメントの行である。
 * 検査の対象ではない種類のファイルでは `null`
 */
export function proseLines(path, text) {
  if (path.toLowerCase().endsWith(".md")) {
    return withoutMentions(text)
      .split("\n")
      .map((line, index) => ({ number: index + 1, text: line }));
  }
  const lines = commentLines(path, text);
  return lines?.map(({ number, text: line }) => ({ number, text: withoutMentions(line) })) ?? null;
}

/** @returns {{ number: number, text: string, word: string, instead: string }[]} */
export function hitsIn(lines, terms) {
  return lines.flatMap(({ number, text }) =>
    terms
      .filter(({ pattern }) => pattern.test(text))
      .map(({ word, instead }) => ({ number, text: text.trim(), word, instead })),
  );
}

function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function isSkipped(path) {
  return SKIPPED.some((skipped) => skipped.test(path));
}

function trackedFiles(root, paths) {
  return git(["ls-files", "-z", "--full-name", "--", ...paths], paths.length > 0 ? undefined : root)
    .split("\0")
    .filter((path) => path !== "" && !isSkipped(path));
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** @returns {{ sources: { path: string, lines: { number: number, text: string }[] }[], errors: string[] }} */
function sourcesOf(root, paths) {
  const sources = [];
  const errors = [];
  const seen = new Set();
  const read = (path) => {
    if (seen.has(path)) return true;
    const lines = proseLines(path, readFileSync(join(root, path), "utf8"));
    if (lines === null) return false;
    seen.add(path);
    sources.push({ path, lines });
    return true;
  };
  if (paths.length === 0) {
    trackedFiles(root, [])
      .filter((path) => isFile(join(root, path)))
      .forEach(read);
    return { sources, errors };
  }
  for (const path of paths) {
    if (isFile(path)) {
      const file = relative(root, resolve(path));
      if (isSkipped(file)) console.error(`${path}: 検査しないファイルである`);
      else if (!read(file)) errors.push(`${path}: 検査の対象ではない種類のファイルである`);
      continue;
    }
    const files = trackedFiles(root, [path]).filter((file) => isFile(join(root, file)));
    if (files.length === 0) errors.push(`${path}: git が管理するファイルがない`);
    else if (files.filter(read).length === 0) {
      errors.push(`${path}: 検査の対象の種類のファイルがない`);
    }
  }
  return { sources, errors };
}

function main(args) {
  const summary = args.includes("--summary");
  const paths = args.filter((arg) => !arg.startsWith("--"));
  const targets = [args.includes("--all"), args.includes("--stdin"), paths.length > 0];
  if (
    targets.filter(Boolean).length !== 1 ||
    args.some((arg) => arg.startsWith("--") && !OPTIONS.includes(arg))
  ) {
    console.error(USAGE);
    return 2;
  }
  const terms = loadTerms();
  let sources;
  if (args.includes("--stdin")) {
    const lines = withoutMentions(readFileSync(0, "utf8")).split("\n");
    sources = [
      { path: "<標準入力>", lines: lines.map((text, index) => ({ number: index + 1, text })) },
    ];
  } else {
    let found;
    try {
      const root = git(["rev-parse", "--show-toplevel"]).trim();
      found = sourcesOf(root, paths);
    } catch (error) {
      if (typeof error.stderr !== "string") throw error;
      console.error(error.stderr.trim());
      return 2;
    }
    if (found.errors.length > 0) {
      found.errors.forEach((error) => console.error(error));
      return 2;
    }
    sources = found.sources;
  }

  const counts = new Map();
  let total = 0;
  for (const { path, lines } of sources) {
    for (const hit of hitsIn(lines, terms)) {
      total += 1;
      counts.set(hit.word, (counts.get(hit.word) ?? 0) + 1);
      if (!summary) {
        console.log(
          `${path}:${hit.number}: 「${hit.word}」は使用しない。代わりに使用する語: ${hit.instead}`,
        );
        console.log(`    ${hit.text.slice(0, 120)}`);
      }
    }
  }
  if (summary) {
    for (const [word, count] of [...counts].sort((a, b) => b[1] - a[1])) {
      console.log(`${String(count).padStart(6)} ${word}`);
    }
  }
  console.error(`使用しない語に該当した、行と語の組: ${total}`);
  return total === 0 ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(SCRIPT)) {
  process.exit(main(process.argv.slice(2)));
}
