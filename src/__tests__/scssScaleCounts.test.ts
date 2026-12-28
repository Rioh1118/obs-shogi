import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { REPO_ROOT, SRC, scssFiles } from "@/__tests__/walk";
import type { Bucket, Finding } from "@/__tests__/scssScale";
import { BUCKETS, EXEMPT_MARKER, scan } from "@/__tests__/scssScale";

const BASELINE: Record<Bucket, number> = {
  "font-size": 1,
  "border-radius": 0,
  spacing: 10,
  elevation: 0,
  motion: 3,
  family: 4,
  "font-weight": 0,
  indirect: 18,
  exempt: 12,
};

const TOKEN_SOURCE = join(SRC, "index.scss");

function emptyCounts(): Record<Bucket, number> {
  return Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0])) as Record<Bucket, number>;
}

function emptySamples(): Record<Bucket, string[]> {
  return Object.fromEntries(BUCKETS.map((bucket) => [bucket, [] as string[]])) as Record<
    Bucket,
    string[]
  >;
}

const MIN_SCSS_FILES = 80;

let scanned = 0;
const counts = emptyCounts();
const samples = emptySamples();

beforeAll(() => {
  for (const file of scssFiles(SRC)) {
    scanned += 1;
    let findings: Finding[];
    try {
      findings = scan(readFileSync(file, "utf8"), {
        tokenSource: file === TOKEN_SOURCE,
        from: file,
      });
    } catch (error) {
      throw new Error(`${relative(REPO_ROOT, file)} を解析できない: ${String(error)}`);
    }

    for (const { bucket, line, text } of findings) {
      counts[bucket] += 1;
      if (samples[bucket].length < 5) {
        samples[bucket].push(`${relative(REPO_ROOT, file)}:${line}  ${text}`);
      }
    }
  }
});

const VARIABLE_DEFINITION = /^\s*\$([\w-]+)\s*:/gm;

function definedIn(file: string): Set<string> {
  const names = new Set<string>();
  for (const match of readFileSync(file, "utf8").matchAll(VARIABLE_DEFINITION)) {
    names.add(match[1]);
  }
  return names;
}

const TOKEN_REFERENCE = /\bindex\.\$([\w-]+)/g;

describe("SCSS のトークン名", () => {
  it("参照しているトークンが `index.scss` に実在する", () => {
    const tokens = definedIn(TOKEN_SOURCE);
    const missing = scssFiles(SRC).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(TOKEN_REFERENCE)]
        .map((match) => match[1])
        .filter((name) => !tokens.has(name))
        .map((name) => `${relative(REPO_ROOT, file)}  index.$${name}`),
    );

    expect(
      missing,
      [
        "`index.scss` に無いトークンを参照している。**`vite build` が Undefined variable で止まる。**",
        "`npm run verify` はコンパイルしないので、ここが無いと gate を素通りする。",
        ...missing,
      ].join("\n"),
    ).toEqual([]);
  });

  it("カスタムプロパティの値で Sass の変数が補間されている", () => {
    const RAW = /^\s*--[\w-]+:\s*([^;]*);/gm;
    const bare = scssFiles(SRC).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(RAW)]
        .map((match) => match[1]!)
        .filter((value) => /index\.\$/.test(value.replace(/#\{[^}]*\}/g, "")))
        .map((value) => `${relative(REPO_ROOT, file)}  ${value.trim()}`),
    );

    expect(
      bare,
      [
        "カスタムプロパティの値に Sass の変数が素で入っている。",
        "**`var()` が無効値になり、その宣言だけが黙って落ちる**（コンパイルは通る）。",
        "`#{}` で包むこと。",
        ...bare,
      ].join("\n"),
    ).toEqual([]);
  });

  it("ファイルローカルの変数がトークンと同名にならない", () => {
    const tokens = definedIn(TOKEN_SOURCE);
    const collisions = scssFiles(SRC)
      .filter((file) => file !== TOKEN_SOURCE)
      .flatMap((file) =>
        [...definedIn(file)]
          .filter((name) => tokens.has(name))
          .map((name) => `${relative(REPO_ROOT, file)}  $${name}`),
      );

    expect(
      collisions,
      [
        "トークンと同名のローカル変数がある。名前空間が違うのでコンパイルは通るが、",
        "同じ名前が同じファイルの中で別の値を持つ。トークンへ寄せる置換で値が黙って変わる。",
        ...collisions,
      ].join("\n"),
    ).toEqual([]);
  });
});

function guidance(bucket: Bucket, actual: number): string {
  if (bucket === "exempt") {
    return [
      `${EXEMPT_MARKER} の注記が付いた宣言が基準値 ${BASELINE[bucket]} 件に対して ${actual} 件ある。`,
      `注記を1つ足したなら、元の区分を1減らしてこの数を ${actual} に上げること。`,
      `この区分に寄せ先のトークンは無い。注記そのものが妥当かをレビューで見るための区分。`,
    ].join("\n");
  }
  return [
    `${bucket} の直値が基準値 ${BASELINE[bucket]} 件に対して ${actual} 件ある。`,
    `増えたなら src/index.scss のトークンを使うこと。`,
    `どの宣言を足したかは git diff で見ること。`,
    `減ったなら BASELINE を ${actual} に下げること。`,
    `スケールに載らない寸法は ${EXEMPT_MARKER} の注記で exempt の区分へ移せるが、`,
    `区分を移すだけで数は消えないので、exempt の行も一緒に動かすことになる。`,
  ].join("\n");
}

describe("SCSS のスケール", () => {
  it("走査が空振りしていない", () => {
    expect(scanned).toBeGreaterThanOrEqual(MIN_SCSS_FILES);
  });

  for (const bucket of BUCKETS) {
    it(`${bucket} の直値が基準値と一致する`, () => {
      expect(
        counts[bucket],
        [
          guidance(bucket, counts[bucket]),
          `--- この区分の例（走査順の先頭。あなたが足した行とは限らない） ---`,
          ...samples[bucket],
        ].join("\n"),
      ).toBe(BASELINE[bucket]);
    });
  }
});
