import type { ChildNode, Comment, Declaration } from "postcss";
import scss from "postcss-scss";

const SPACING_PROPERTIES = new Set([
  "gap",
  "row-gap",
  "column-gap",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-inline",
  "padding-block",
  "padding-inline-start",
  "padding-inline-end",
  "padding-block-start",
  "padding-block-end",
  "margin-inline",
  "margin-block",
  "margin-inline-start",
  "margin-inline-end",
  "margin-block-start",
  "margin-block-end",
]);

const ELEVATION_PROPERTIES = new Set(["box-shadow", "text-shadow"]);

const MOTION_PROPERTIES = new Set([
  "transition",
  "transition-duration",
  "transition-delay",
  "animation",
  "animation-duration",
  "animation-delay",
]);

const FONT_FAMILY_PROPERTIES = new Set(["font-family"]);

/**
 * トークンを使用しない値の区分。
 *
 * `indirect` は、変数、カスタムプロパティ、`INDIRECT_AT_RULES` の at-rule のパラメータに記載した値である。
 * `@media` の条件は対象にしない。`exempt` は、`EXEMPT_MARKER`
 * を記載した値で、元の区分には数えない。
 */
export const BUCKETS = [
  "font-size",
  "border-radius",
  "spacing",
  "elevation",
  "motion",
  "family",
  "font-weight",
  "indirect",
  "exempt",
] as const;

export type Bucket = (typeof BUCKETS)[number];

/** 値を `exempt` の区分に移動する注記。宣言または at-rule が終了する行の、直後のコメントに記載する */
export const EXEMPT_MARKER = "scale-exempt";

const RAW_LENGTH = /(?<![\w$.])-?\d*\.?\d+(rem|px|em)\b/;

const RAW_RADIUS = /(?<![\w$.])-?\d*\.?\d+(rem|px|em|%)/;

const RAW_WEIGHT = /(?<![\w$.])\d{3}\b/;

const RAW_DURATION = /(?<![\w$.])-?\d*\.?\d+m?s\b/;

/** 値から、`#{}` の補間、SCSS の変数、`var()` のカスタムプロパティの名前を除く。`var()` の代替の値は残る */
export function stripTokenReferences(value: string): string {
  return value
    .replace(/#\{[^}]*\}/g, "")
    .replace(/\$[\w-]+/g, "")
    .replace(/var\(\s*--[\w-]+/g, "");
}

/** プロパティの名前に対応する区分を返す。件数を数えないプロパティの場合は `null` を返す。`exempt` は返さない */
export function bucketOf(property: string): Bucket | null {
  const name = property.toLowerCase();
  if (name === "font-size" || name === "border-radius" || name === "font-weight") return name;
  if (SPACING_PROPERTIES.has(name)) return "spacing";
  if (ELEVATION_PROPERTIES.has(name)) return "elevation";
  if (MOTION_PROPERTIES.has(name)) return "motion";
  if (FONT_FAMILY_PROPERTIES.has(name)) return "family";
  if (name.startsWith("$") || name.startsWith("--")) return "indirect";
  return null;
}

function isLoopingAnimation(property: string, value: string): boolean {
  return property.toLowerCase().startsWith("animation") && /\binfinite\b/.test(value);
}

/**
 * 値が、トークンを使用しないで直接記載した値を含むかどうかを返す。
 *
 * 長さは、`rem`、`px`、`em` の値だけを対象にする。`border-radius` の区分では `%` も対象にする。
 * `family` の区分では、複数のフォントを列挙した値だけを対象にする。`motion` の区分では、`infinite` を指定した
 * アニメーションの時間を対象にしない。
 */
export function hasRawLiteral(bucket: Bucket, property: string, value: string): boolean {
  const rest = stripTokenReferences(value);
  if (bucket === "border-radius") return RAW_RADIUS.test(rest);
  if (bucket === "motion") {
    return RAW_DURATION.test(rest) && !isLoopingAnimation(property, rest);
  }
  if (bucket === "family") return rest.includes(",");
  if (bucket === "font-weight") return RAW_WEIGHT.test(rest);
  return RAW_LENGTH.test(rest);
}

export type Finding = { bucket: Bucket; line: number; text: string };

function isComment(node: ChildNode): node is Comment {
  return node.type === "comment";
}

function isExempt(node: ChildNode): boolean {
  const comment = node.next();
  return (
    comment !== undefined &&
    isComment(comment) &&
    comment.source?.start?.line === node.source?.end?.line &&
    comment.text.includes(EXEMPT_MARKER)
  );
}

const INDIRECT_AT_RULES = new Set([
  "include",
  "mixin",
  "function",
  "return",
  "each",
  "for",
  "use",
  "forward",
]);

function paramsHaveRawLiteral(params: string): boolean {
  return RAW_LENGTH.test(stripTokenReferences(params));
}

/**
 * 1つの SCSS のファイルから、トークンを使用しないで直接記載した値を返す。構文解析に失敗した場合は、例外を発生させる。
 *
 * @param options.tokenSource トークンを定義するファイルかどうか。真の場合は、変数とカスタムプロパティの宣言を対象にしない
 * @param options.from 構文解析のエラーに表示するファイルの名前
 */
export function scan(source: string, options: { tokenSource?: boolean; from?: string } = {}) {
  const findings: Finding[] = [];
  const root = scss.parse(source, { from: options.from });

  root.walkDecls((decl: Declaration) => {
    const bucket = bucketOf(decl.prop);
    if (!bucket) return;
    if (bucket === "indirect" && options.tokenSource) return;
    if (!hasRawLiteral(bucket, decl.prop, decl.value)) return;
    findings.push({
      bucket: isExempt(decl) ? "exempt" : bucket,
      line: decl.source?.start?.line ?? 0,
      text: `${decl.prop}: ${decl.value};`,
    });
  });

  root.walkAtRules((rule) => {
    if (!INDIRECT_AT_RULES.has(rule.name.toLowerCase())) return;
    if (!paramsHaveRawLiteral(rule.params)) return;
    findings.push({
      bucket: isExempt(rule) ? "exempt" : "indirect",
      line: rule.source?.start?.line ?? 0,
      text: `@${rule.name} ${rule.params};`,
    });
  });

  return findings;
}
