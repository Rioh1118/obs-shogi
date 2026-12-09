import { lint } from "markdownlint/promise";
import { remark } from "remark";
import remarkValidateLinks from "remark-validate-links";
import { engine, type FileSet } from "unified-engine";
import { VFile } from "vfile";

/**
 * Markdown のリンクの解決と、参照リンクの使用と定義の対応を、既製の道具に見させる。
 * 相対リンクのファイルと見出しは remark-validate-links、参照リンクは markdownlint の MD052・MD053。
 *
 * 文書は中身ごと受け取る。リンク先がこの集合に無ければ、道具がディスクを見に行く。
 */
export type MarkdownFile = { path: string; value: string };

/**
 * remark-validate-links 13 は、ファイルをまたぐ見出しの解決に、engine が2つ目の引数で渡すファイルの集合を使う
 * （`remarkValidateLinks(options, fileSet)`）。unified-engine 11 の `plugins` の型は、引数も木も
 * `unknown` で受ける plugin しか取らない（`PluginTupleSupportingSpecifiers`）ので、包んで渡し直す。
 */
function validateLinks(_options: unknown, fileSet: unknown) {
  const check = remarkValidateLinks({ repository: false }, fileSet as FileSet);
  return (tree: unknown, file: VFile) => check(tree as Parameters<typeof check>[0], file);
}

/** 集合の全ファイルを1回で渡す。1つずつ渡すと、他の文書の見出しを見ない */
export async function brokenLinks(files: MarkdownFile[], cwd: string): Promise<string[]> {
  const { fileSet } = await engine({
    processor: remark(),
    files: files.map((f) => new VFile({ path: f.path, cwd, value: f.value })),
    cwd,
    plugins: [validateLinks],
    detectConfig: false,
    detectIgnore: false,
    output: false,
    out: false,
    silent: true,
    color: false,
    reporter: () => "",
  });

  return fileSet.files.flatMap((file) =>
    file.messages
      .filter((m) => m.source?.startsWith("remark-validate-links"))
      .map((m) => `${file.path}:${m.line}  ${m.reason}`),
  );
}

const REFERENCE_RULES = new Set(["MD052", "MD053"]);

export async function brokenReferences(files: MarkdownFile[]): Promise<string[]> {
  const result = await lint({
    strings: Object.fromEntries(files.map((f) => [f.path, f.value])),
    config: {
      default: false,
      // markdownlint 0.42.2 は、`default: false` で MD051 を外すと MD052 と MD053 も
      // 何も報告しなくなる（この版で確認した）。見出しは上の道具が見るので、MD051 の結果は捨てる。
      MD051: true,
      MD052: { shortcut_syntax: false },
      MD053: true,
    },
  });

  return Object.entries(result).flatMap(([path, errors]) =>
    errors
      .filter((e) => REFERENCE_RULES.has(e.ruleNames[0] ?? ""))
      .map((e) => `${path}:${e.lineNumber}  ${e.ruleDescription}（${e.errorDetail}）`),
  );
}
