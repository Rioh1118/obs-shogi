import type { ChildNode, Container, Declaration } from "postcss";
import scss from "postcss-scss";

/** sRGB の色。`r`、`g`、`b` は0から255、`a` は0から1である */
export type Rgba = { r: number; g: number; b: number; a: number };

/** 通常の大きさの文字に必要なコントラスト比（WCAG の達成基準 1.4.3） */
export const AA_NORMAL = 4.5;
/** 24px 以上の文字と、18.66px 以上の太字に必要なコントラスト比（WCAG の達成基準 1.4.3） */
export const AA_LARGE = 3;

const NAMED: Record<string, Rgba> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  black: { r: 0, g: 0, b: 0, a: 1 },
};

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, n));
}

function parseHex(hex: string): Rgba | null {
  const body = hex.slice(1);
  if (body.length === 3) {
    const [r, g, b] = [...body].map((c) => parseInt(c + c, 16));
    return { r, g, b, a: 1 };
  }
  if (body.length === 6) {
    return {
      r: parseInt(body.slice(0, 2), 16),
      g: parseInt(body.slice(2, 4), 16),
      b: parseInt(body.slice(4, 6), 16),
      a: 1,
    };
  }
  return null;
}

function splitCall(value: string): { name: string; args: string[] } | null {
  const open = value.indexOf("(");
  if (open < 0 || !value.trimEnd().endsWith(")")) return null;
  const name = value.slice(0, open).trim().toLowerCase();
  if (!/^[\w-]+$/.test(name)) return null;

  const inner = value.slice(open + 1, value.lastIndexOf(")"));
  const args: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of inner) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      args.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  args.push(current.trim());
  return { name, args };
}

function parseMix(args: string[], vars: Map<string, string>): Rgba | null {
  if (args.length !== 3) return null;
  if (!/^in\s+srgb$/i.test(args[0])) return null;

  const parts = args.slice(1).map((arg) => {
    const m = arg.match(/^(.*?)\s+(\d*\.?\d+)%$/);
    return m
      ? { color: resolveColor(m[1], vars), weight: Number(m[2]) / 100 }
      : { color: resolveColor(arg, vars), weight: null };
  });

  const [first, second] = parts;
  if (!first.color || !second.color) return null;

  const w1 = first.weight ?? (second.weight === null ? 0.5 : 1 - second.weight);
  const w2 = second.weight ?? 1 - w1;
  if (Math.abs(w1 + w2 - 1) > 1e-6) return null;

  return {
    r: first.color.r * w1 + second.color.r * w2,
    g: first.color.g * w1 + second.color.g * w2,
    b: first.color.b * w1 + second.color.b * w2,
    a: first.color.a * w1 + second.color.a * w2,
  };
}

/**
 * CSS または SCSS の色の値を計算する。
 *
 * `vars` は、`$` を含む変数の名前と、値の対応である。計算できない値（グラデーション、`currentColor`、`var()`、
 * `vars` にない変数）の場合は `null` を返す。`null` は透明を表さない。
 */
export function resolveColor(raw: string, vars: Map<string, string>): Rgba | null {
  const value = raw.trim().replace(/\s*!(default|important)\s*$/, "");
  if (!value) return null;

  if (value in NAMED) return NAMED[value];
  if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(value)) return parseHex(value);

  const varMatch = value.match(/^(?:[\w-]+\.)?(\$[\w-]+)$/);
  if (varMatch) {
    const referenced = vars.get(varMatch[1]);
    return referenced === undefined ? null : resolveColor(referenced, vars);
  }

  const call = splitCall(value);
  if (!call) return null;

  if (call.name === "color-mix") return parseMix(call.args, vars);

  if (call.name === "rgba" || call.name === "rgb") {
    if (call.args.length === 2) {
      const base = resolveColor(call.args[0], vars);
      const alpha = Number(call.args[1]);
      if (!base || Number.isNaN(alpha)) return null;
      return { ...base, a: base.a * alpha };
    }
    if (call.args.length === 3 || call.args.length === 4) {
      const nums = call.args.map(Number);
      if (nums.some(Number.isNaN)) return null;
      return {
        r: clamp255(nums[0]),
        g: clamp255(nums[1]),
        b: clamp255(nums[2]),
        a: call.args.length === 4 ? nums[3] : 1,
      };
    }
  }

  return null;
}

/** 不透明な背景 `bg` の上に `fg` を重ねた色を返す。`bg` の `a` は1として扱う */
export function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function channelLuminance(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG が定義する相対輝度を、0から1で返す。`a` は使用しない */
export function relativeLuminance({ r, g, b }: Rgba): number {
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** 2つの色のコントラスト比を、1から21で返す。`a` は使用しないので、半透明の色は先に `composite` で重ねる */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * SCSS の変数の宣言を `into` に追加して、`into` を返す。
 *
 * 値は計算しないで、記載されている文字列で格納する。同じ名前の変数は、後の宣言の値になる。
 */
export function collectVariables(source: string, into = new Map<string, string>()) {
  const root = scss.parse(source);
  root.walkDecls((decl) => {
    if (decl.prop.startsWith("$")) into.set(decl.prop, decl.value);
  });
  return into;
}

export type ContrastPair = {
  line: number;
  selector: string;
  ratio: number;
  threshold: number;
  fg: string;
  bg: string;
};

export type ContrastScan = {
  /** 色、背景、不透明度のどれかを宣言した規則のうち、文字と背景の両方の色を計算できた規則のコントラスト比。基準を満たす組も含む */
  pairs: ContrastPair[];
  /** 色、背景、不透明度のどれかを宣言した規則のうち、文字または背景の色を計算できなかった規則の数。合格を表さない */
  unmeasured: number;
};

type Context = {
  surface: Rgba | null;
  bgText: string;
  color: Rgba | null;
  colorText: string;
  fontSize: number | null;
  bold: boolean;
  opacity: number;
};

const ROOT_CONTEXT: Context = {
  surface: null,
  bgText: "",
  color: null,
  colorText: "",
  fontSize: null,
  bold: false,
  opacity: 1,
};

function isDeclaration(node: ChildNode): node is Declaration {
  return node.type === "decl";
}

function toRem(value: string, vars: Map<string, string>): number | null {
  const varMatch = value.trim().match(/^(?:[\w-]+\.)?(\$[\w-]+)$/);
  if (varMatch) {
    const referenced = vars.get(varMatch[1]);
    return referenced === undefined ? null : toRem(referenced, vars);
  }
  const m = value.trim().match(/^(-?\d*\.?\d+)(rem|px)$/);
  if (!m) return null;
  return m[2] === "rem" ? Number(m[1]) : Number(m[1]) / 10;
}

function isBoldValue(value: string, vars: Map<string, string>): boolean {
  const token = value.trim().match(/^(?:[\w-]+\.)?(\$[\w-]+)$/);
  const v = (token ? (vars.get(token[1]) ?? value) : value).trim();
  if (v === "bold" || v === "bolder") return true;
  const n = Number(v);
  return !Number.isNaN(n) && n >= 700;
}

function thresholdFor(ctx: Context): number {
  if (ctx.fontSize === null) return AA_NORMAL;
  if (ctx.fontSize >= 2.4) return AA_LARGE;
  if (ctx.fontSize >= 1.866 && ctx.bold) return AA_LARGE;
  return AA_NORMAL;
}

function isDisabledState(node: Container): boolean {
  const selector = (node as { selector?: string }).selector ?? "";
  const withoutNot = selector.replace(/:not\([^)]*\)/g, "");
  return /:disabled|\[disabled\]|aria-disabled/.test(withoutNot);
}

function isSameElement(node: Container): boolean {
  const selector = (node as { selector?: string }).selector ?? "";
  return /^&[:.[]/.test(selector.trim());
}

function hasNoText(node: Container): boolean {
  const selector = (node as { selector?: string }).selector ?? "";
  if (/::-webkit-scrollbar/.test(selector)) return true;
  if (!/::(before|after)\b/.test(selector)) return false;

  return (node.nodes ?? []).some(
    (child) =>
      isDeclaration(child) && child.prop === "content" && /^(""|'')$/.test(child.value.trim()),
  );
}

function selectorOf(node: Container): string {
  const anyNode = node as { selector?: string; name?: string; params?: string };
  if (anyNode.selector) return anyNode.selector.replace(/\s+/g, " ");
  if (anyNode.name) return `@${anyNode.name} ${anyNode.params ?? ""}`.trim();
  return "";
}

function visit(node: Container, inherited: Context, vars: Map<string, string>, scan: ContrastScan) {
  const next: Context = { ...inherited };
  let declaresPair = false;

  for (const child of node.nodes ?? []) {
    if (!isDeclaration(child)) continue;
    const prop = child.prop.toLowerCase();

    if (prop === "background" || prop === "background-color") {
      declaresPair = true;
      const parsed = resolveColor(child.value, vars);
      next.bgText = `${child.prop}: ${child.value}`;
      if (!parsed) {
        next.surface = null;
      } else if (parsed.a === 0) {
        next.surface = inherited.surface;
        next.bgText = inherited.bgText;
      } else if (parsed.a === 1) {
        next.surface = parsed;
      } else {
        next.surface = inherited.surface ? composite(parsed, inherited.surface) : null;
      }
    }

    if (prop === "color") {
      declaresPair = true;
      const parsed = resolveColor(child.value, vars);
      next.color = parsed;
      next.colorText = `color: ${child.value}`;
    }

    if (prop === "font-size") next.fontSize = toRem(child.value, vars);
    if (prop === "font-weight") next.bold = isBoldValue(child.value, vars);

    if (prop === "opacity") {
      declaresPair = true;
      const value = Number(child.value.trim());
      if (!Number.isNaN(value)) {
        next.opacity = isSameElement(node) ? value : inherited.opacity * value;
      }
    }
  }

  if (declaresPair && next.colorText && !isDisabledState(node) && !hasNoText(node)) {
    const fadesInto = next.opacity < 1 ? inherited.surface : next.surface;

    if (next.color && next.surface && fadesInto) {
      const fade = (color: Rgba) =>
        next.opacity < 1 ? composite({ ...color, a: next.opacity }, fadesInto) : color;

      const surface = fade(next.surface);
      const text = next.color.a < 1 ? composite(next.color, next.surface) : next.color;

      scan.pairs.push({
        line: node.source?.start?.line ?? 0,
        selector: selectorOf(node),
        ratio: contrastRatio(fade(text), surface),
        threshold: thresholdFor(next),
        fg: next.colorText,
        bg: next.bgText,
      });
    } else {
      scan.unmeasured += 1;
    }
  }

  for (const child of node.nodes ?? []) {
    if (child.type === "rule" || child.type === "atrule") {
      visit(child, next, vars, scan);
    }
  }
}

/**
 * 1つの SCSS のファイルの、文字と背景のコントラスト比を計算する。
 *
 * 入れ子の規則は、外側の規則の色、背景、文字の大きさ、不透明度を継承する。無効にした状態のセレクタ（`:disabled`、
 * `[disabled]`、`aria-disabled`）は、WCAG の達成基準 1.4.3 の対象ではないので、`pairs` と `unmeasured` の
 * どちらにも含まない。その規則の中の、入れ子の規則は含む。`content` が空の疑似要素と、スクロールバーの疑似要素も、文字がないので含まない。
 * 構文解析に失敗した場合は、例外を発生させる。
 *
 * @param options.vars 他のファイルで宣言した変数。`source` の変数と同じ名前の場合は、`source` の値を使用する
 * @param options.from 構文解析のエラーに表示するファイルの名前
 * @param options.surface 最も外側の規則の背景。省略した場合は、背景を宣言していない規則を `unmeasured` に数える
 */
export function scanContrast(
  source: string,
  options: { vars: Map<string, string>; from?: string; surface?: Rgba } = { vars: new Map() },
): ContrastScan {
  const scan: ContrastScan = { pairs: [], unmeasured: 0 };
  const root = scss.parse(source, { from: options.from });
  const vars = collectVariables(source, new Map(options.vars));
  visit(root, { ...ROOT_CONTEXT, surface: options.surface ?? null }, vars, scan);
  return scan;
}
