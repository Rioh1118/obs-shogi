import ts from "typescript";

const TS_FILES = /\.[cm]?[jt]sx?$/;
const HASH_FILES = /(?:\.(?:sh|ya?ml|toml|py)|(?:^|\/)\.gitignore|\.prettierignore)$/;

function scriptKind(path) {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  return /\.[cm]?js$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

function isJsxParent(node) {
  return node.kind === ts.SyntaxKind.JsxElement || node.kind === ts.SyntaxKind.JsxFragment;
}

function jsxTextFollows(token) {
  const parent = token.parent;
  if (token.kind === ts.SyntaxKind.CloseBraceToken) {
    return parent.kind === ts.SyntaxKind.JsxExpression && isJsxParent(parent.parent);
  }
  if (token.kind !== ts.SyntaxKind.GreaterThanToken) return false;
  switch (parent.kind) {
    case ts.SyntaxKind.JsxOpeningElement:
      return token.end === parent.end;
    case ts.SyntaxKind.JsxOpeningFragment:
      return true;
    case ts.SyntaxKind.JsxSelfClosingElement:
      return token.end === parent.end && isJsxParent(parent.parent);
    case ts.SyntaxKind.JsxClosingElement:
    case ts.SyntaxKind.JsxClosingFragment:
      return isJsxParent(parent.parent.parent);
    default:
      return false;
  }
}

function tsCommentRanges(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, scriptKind(path));
  const ranges = new Map();
  const add = (start, end) => {
    ranges.set(start, end);
  };
  const shebang = (ts.getShebang(source) ?? "").length;
  const visit = (node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode)
      return;
    if (node.kind > ts.SyntaxKind.LastToken) {
      node.getChildren(file).forEach(visit);
      return;
    }
    if (node.pos === node.end) return;
    if (node.kind !== ts.SyntaxKind.JsxText) {
      ts.forEachLeadingCommentRange(source, node.pos === 0 ? shebang : node.pos, add);
    }
    if (!jsxTextFollows(node)) ts.forEachTrailingCommentRange(source, node.end, add);
  };
  visit(file);
  return [...ranges].map(([start, end]) => ({ start, end }));
}

function rustCommentRanges(source) {
  const ranges = [];
  const length = source.length;
  const identifierStart = /[A-Za-z_\u0080-\uffff]/;
  const identifierPart = /[A-Za-z0-9_\u0080-\uffff]/;
  const afterString = (from) => {
    let at = from;
    while (at < length) {
      if (source[at] === "\\") at += 2;
      else if (source[at] === '"') return at + 1;
      else at += 1;
    }
    return length;
  };
  const afterQuotedChar = (from) => {
    let at = from;
    while (at < length && source[at] !== "'") at += source[at] === "\\" ? 2 : 1;
    return at + 1;
  };
  let at = 0;
  while (at < length) {
    const char = source[at];
    const next = source[at + 1];
    if (char === "/" && next === "/") {
      let end = source.indexOf("\n", at);
      if (end < 0) end = length;
      ranges.push({ start: at, end });
      at = end;
    } else if (char === "/" && next === "*") {
      let depth = 1;
      let end = at + 2;
      while (end < length && depth > 0) {
        if (source.startsWith("/*", end)) {
          depth += 1;
          end += 2;
        } else if (source.startsWith("*/", end)) {
          depth -= 1;
          end += 2;
        } else end += 1;
      }
      ranges.push({ start: at, end });
      at = end;
    } else if (char === '"') {
      at = afterString(at + 1);
    } else if (char === "'") {
      if (next === "\\") at = afterQuotedChar(at + 1);
      else {
        const width = source.codePointAt(at + 1) > 0xffff ? 2 : 1;
        at = source[at + 1 + width] === "'" ? at + 2 + width : at + 1;
      }
    } else if (identifierStart.test(char)) {
      let end = at;
      while (end < length && identifierPart.test(source[end])) end += 1;
      const word = source.slice(at, end);
      let hashes = 0;
      while (source[end + hashes] === "#") hashes += 1;
      if (["r", "br", "cr"].includes(word) && source[end + hashes] === '"') {
        const close = `"${"#".repeat(hashes)}`;
        const closeAt = source.indexOf(close, end + hashes + 1);
        at = closeAt < 0 ? length : closeAt + close.length;
      } else if (["b", "c"].includes(word) && source[end] === '"') at = afterString(end + 1);
      else if (word === "b" && source[end] === "'") at = afterQuotedChar(end + 1);
      else at = end;
    } else at += 1;
  }
  return ranges;
}

function cssCommentRanges(source, lineComments) {
  const ranges = [];
  const length = source.length;
  let at = 0;
  while (at < length) {
    const char = source[at];
    if (char === '"' || char === "'") {
      let end = at + 1;
      while (end < length && source[end] !== char && source[end] !== "\n") {
        end += source[end] === "\\" ? 2 : 1;
      }
      at = end + 1;
    } else if (source.startsWith("url(", at)) {
      let end = at + 4;
      while (end < length && /\s/.test(source[end])) end += 1;
      if (source[end] === '"' || source[end] === "'") at = end;
      else {
        const close = source.indexOf(")", end);
        at = close < 0 ? length : close + 1;
      }
    } else if (char === "/" && source[at + 1] === "*") {
      let end = source.indexOf("*/", at + 2);
      end = end < 0 ? length : end + 2;
      ranges.push({ start: at, end });
      at = end;
    } else if (lineComments && char === "/" && source[at + 1] === "/") {
      let end = source.indexOf("\n", at);
      if (end < 0) end = length;
      ranges.push({ start: at, end });
      at = end;
    } else at += 1;
  }
  return ranges;
}

function hashCommentRanges(source, yaml) {
  const ranges = [];
  let offset = 0;
  let blockScalarIndent = -1;
  for (const line of source.split("\n")) {
    const indent = line.length - line.trimStart().length;
    const insideBlockScalar =
      blockScalarIndent >= 0 && (line.trim() === "" || indent > blockScalarIndent);
    if (!insideBlockScalar) {
      blockScalarIndent = yaml && /(?::|^\s*-)\s*[|>][+\-\d]*\s*(?:#.*)?$/.test(line) ? indent : -1;
      let quote = null;
      for (let at = 0; at < line.length; at += 1) {
        const char = line[at];
        if (quote) {
          if (char === "\\" && quote === '"') at += 1;
          else if (char === quote) quote = null;
        } else if (char === '"' || char === "'") quote = char;
        else if (char === "#" && (at === 0 || /\s/.test(line[at - 1]))) {
          if (!(offset === 0 && at === 0 && line.startsWith("#!"))) {
            ranges.push({ start: offset + at, end: offset + line.length });
          }
          break;
        }
      }
    }
    offset += line.length + 1;
  }
  return ranges;
}

function markupCommentRanges(source) {
  const ranges = [];
  const opening = /<!--|<(style|script)\b[^>]*>/gi;
  for (let match = opening.exec(source); match !== null; match = opening.exec(source)) {
    if (match[1] === undefined) {
      const close = source.indexOf("-->", match.index + 4);
      const end = close < 0 ? source.length : close + 3;
      ranges.push({ start: match.index, end });
      opening.lastIndex = end;
      continue;
    }
    const bodyStart = opening.lastIndex;
    const close = source.slice(bodyStart).search(new RegExp(`</${match[1]}\\s*>`, "i"));
    const bodyEnd = close < 0 ? source.length : bodyStart + close;
    const body = source.slice(bodyStart, bodyEnd);
    const embedded =
      match[1].toLowerCase() === "style"
        ? cssCommentRanges(body, false)
        : tsCommentRanges("embedded.js", body);
    for (const { start, end } of embedded) {
      ranges.push({ start: bodyStart + start, end: bodyStart + end });
    }
    opening.lastIndex = bodyEnd;
  }
  return ranges;
}

function commentRanges(path, source) {
  if (TS_FILES.test(path)) return tsCommentRanges(path, source);
  if (path.endsWith(".rs")) return rustCommentRanges(source);
  if (path.endsWith(".scss")) return cssCommentRanges(source, true);
  if (path.endsWith(".css")) return cssCommentRanges(source, false);
  if (path.endsWith(".json")) return cssCommentRanges(source, true);
  if (HASH_FILES.test(path)) return hashCommentRanges(source, /\.ya?ml$/.test(path));
  if (/\.(?:html|svg)$/.test(path)) return markupCommentRanges(source);
  return null;
}

/**
 * ソースコードのコメントを、行ごとに返す。コメントの記号は含めない。
 *
 * HTML と SVG は、`<style>` と `<script>` の中のコメントも返す。
 *
 * `#` でコメントを開始するファイルでは、ヒアドキュメントと、複数行の文字列の中の、`#` で開始する行も、
 * コメントとして返す。YAML のブロックスカラーの中の行は、シェルのコメントでも返さない。
 *
 * @returns {{ number: number, text: string }[] | null} コメントの形式を定義していない種類のファイルでは `null`
 */
export function commentLines(path, source) {
  const ranges = commentRanges(path.toLowerCase(), source);
  if (ranges === null) return null;
  const lineStarts = [0];
  for (let at = source.indexOf("\n"); at >= 0; at = source.indexOf("\n", at + 1)) {
    lineStarts.push(at + 1);
  }
  const lineOf = (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lineStarts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
  const lines = [];
  for (const { start, end } of ranges.sort((a, b) => a.start - b.start)) {
    const first = lineOf(start);
    source
      .slice(start, end)
      .split("\n")
      .forEach((text, index) => {
        lines.push({
          number: first + index,
          text: text
            .replace(/^\s*(?:\/\/[/!]?|\/\*+!?|\*(?!\/)|#+!?|<!--)/, "")
            .replace(/(?:\*+\/|-->)\s*$/, ""),
        });
      });
  }
  return lines;
}
