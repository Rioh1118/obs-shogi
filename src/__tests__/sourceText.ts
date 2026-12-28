const stripLineComments = (text: string): string => text.replace(/\/\/[^\n]*/g, "");

const SHELL_COMMENT = /(^|\n|[ \t])(#(?!!)[^\n]*)/g;

const stripShellComments = (text: string): string => text.replace(SHELL_COMMENT, "$1");

const stripShellStrings = (text: string): string =>
  text.replace(/"[^"\n]*"/g, '""').replace(/'[^'\n]*'/g, "''");

function openIndex(text: string): number {
  const m = /(^|\n)([ \t]*)\/\*/.exec(text);
  return m ? m.index + m[1].length + m[2].length : -1;
}

/**
 * ソースコードから、コメントを除いた文字列を返す。
 *
 * 構文解析をしないので、除く範囲は次のとおりである。
 *
 * - `c-like`: 行の先頭で開始するブロックコメントと、`//` から行末まで。行の途中で開始するブロックコメントは
 *   コードとして残る。文字列の中の `//` から行末までも除く
 * - `shell`: 語の先頭の `#` から行末までと、1行の中で閉じる引用符の中の文字列。shebang は残る
 *
 * 複数行のブロックコメントを除くので、行の番号は `body` と一致しない。
 */
export const codeOf = (body: string, lang: "c-like" | "shell" = "c-like"): string => {
  if (lang === "shell") return stripShellComments(stripShellStrings(body));

  let out = "";
  let rest = body;

  while (rest.length > 0) {
    const open = openIndex(rest);

    if (open < 0) {
      out += stripLineComments(rest);
      break;
    }

    out += stripLineComments(rest.slice(0, open));

    const close = rest.indexOf("*/", open + 2);
    if (close < 0) break;
    rest = rest.slice(close + 2);
  }

  return out;
};

const lineCommentsIn = (text: string): string => (text.match(/\/\/[^\n]*/g) ?? []).join("\n");

/**
 * ソースコードから、`codeOf` がコメントとして除く範囲だけを連結して返す。
 *
 * `shell` では、引用符の中の文字列を `codeOf` と `commentsOf` の両方が除く。
 */
export const commentsOf = (body: string, lang: "c-like" | "shell" = "c-like"): string => {
  if (lang === "shell") {
    return [...stripShellStrings(body).matchAll(SHELL_COMMENT)].map((m) => m[2]).join("\n");
  }

  let out = "";
  let rest = body;

  while (rest.length > 0) {
    const open = openIndex(rest);

    if (open < 0) {
      out += lineCommentsIn(rest);
      break;
    }

    out += `${lineCommentsIn(rest.slice(0, open))}\n`;

    const close = rest.indexOf("*/", open + 2);
    if (close < 0) {
      out += rest.slice(open);
      break;
    }

    out += `${rest.slice(open, close + 2)}\n`;
    rest = rest.slice(close + 2);
  }

  return out;
};

/**
 * `c-like` のソースコードのうち、コメントを除いて `pattern` に一致する行を、`<rel>:<行の番号>` の形式で返す。
 *
 * 行の番号は、`codeOf` が返す文字列の中の番号である。`pattern` には、`g` フラグがない正規表現を渡す。
 * `g` フラグがあると、`RegExp.prototype.test` が前の行の `lastIndex` を引き継いで、一致する行が結果に
 * 含まれない場合がある。
 */
export function hitsIn(rel: string, body: string, pattern: RegExp): string[] {
  return codeOf(body)
    .split("\n")
    .map((line, i) => (pattern.test(line) ? `${rel}:${i + 1}` : null))
    .filter((hit): hit is string => hit !== null);
}
