import { ESLint } from "eslint";
import { describe, expect, test } from "vitest";
import { LAYERS_TOP_DOWN } from "./eslint.config";

const eslint = new ESLint({ cwd: import.meta.dirname });

async function rulesHit(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map((m) => m.ruleId ?? m.message);
}

const SAMPLES: Record<string, string> = {
  pages: "src/pages/AppLayout.tsx",
  widgets: "src/widgets/kifu-stream/lib/cursorSelection.ts",
  features: "src/features/position-search/ui/PositionSearchModal.tsx",
  entities: "src/entities/kifu/lib/readableMove.ts",
  shared: "src/shared/lib/turn.ts",
};

describe("レイヤ規則", () => {
  const cases = Object.entries(SAMPLES).flatMap(([layer, file]) => {
    const depth = LAYERS_TOP_DOWN.indexOf(layer as (typeof LAYERS_TOP_DOWN)[number]);
    return LAYERS_TOP_DOWN.slice(0, depth).map((upper) => [file, `@/${upper}/x`]);
  });

  test.each(cases)("%s から %s を読むと落ちる", async (file, spec) => {
    expect(await rulesHit(`import "${spec}";\n`, file)).toContain("no-restricted-imports");
  });

  test("下のレイヤは読める", async () => {
    expect(await rulesHit(`import "@/shared/lib/turn";\n`, SAMPLES.entities)).toEqual([]);
  });

  const relativeCases = [
    ...Object.values(SAMPLES),
    "src/app/App.tsx",
    "src/main.tsx",
    "src/__tests__/x.test.ts",
  ].flatMap((file) => ["./x", "../x", ".."].map((spec) => [file, spec]));

  test.each(relativeCases)("%s でも相対 import %s を禁じている", async (file, spec) => {
    expect(await rulesHit(`import "${spec}";\n`, file)).toContain("no-restricted-imports");
  });

  test("src/ の外では相対 import を許す（`@/` が無いので）", async () => {
    expect(await rulesHit(`import "./x";\n`, "vite.config.ts")).toEqual([]);
  });

  test("スライス配下では自スライスの barrel も禁じている", async () => {
    expect(await rulesHit(`import "@/entities/kifu";\n`, SAMPLES.entities)).toContain(
      "no-restricted-imports",
    );
  });

  test("src/__tests__ はどのレイヤも読めない", async () => {
    expect(await rulesHit(`import "@/shared/lib/turn";\n`, "src/__tests__/x.test.ts")).toContain(
      "no-restricted-imports",
    );
  });
});

describe("循環", () => {
  test("`@/` 越しでも輪になる import は落ちる", async () => {
    const code = `export { useNotifications } from "@/shared/lib/notification/useNotifications";\n`;
    expect(await rulesHit(code, "src/shared/lib/notification/context.ts")).toContain(
      "import-x/no-cycle",
    );
  });
});

describe("以前の lint から移した規則", () => {
  test.each([
    ["no-eval", "src/shared/lib/x.ts", `eval("1");\n`],
    ["no-useless-rename", "src/shared/lib/x.ts", `const { a: a } = { a: 1 };\nexport { a };\n`],
    [
      "@typescript-eslint/no-useless-empty-export",
      "src/shared/lib/x.ts",
      `export const a = 1;\nexport {};\n`,
    ],
    ["unicorn/no-thenable", "src/shared/lib/x.ts", `export const o = { then() {} };\n`],
    ["unicorn/no-new-array", "src/shared/lib/x.ts", `export const xs = new Array(3);\n`],
    [
      "unicorn/no-invalid-remove-event-listener",
      "src/shared/lib/x.ts",
      `window.removeEventListener("click", () => {});\n`,
    ],
    [
      "@eslint-react/no-missing-key",
      "src/shared/ui/x.tsx",
      `export const L = ({ xs }: { xs: string[] }) => <ul>{xs.map((x) => <li>{x}</li>)}</ul>;\n`,
    ],
    [
      "@eslint-react/dom-no-void-elements-with-children",
      "src/shared/ui/x.tsx",
      `export const B = () => <br>x</br>;\n`,
    ],
  ])("%s が落とす", async (rule, file, code) => {
    expect(await rulesHit(code, file)).toContain(rule);
  });
});

describe("lint しない場所", () => {
  test.each([
    ".claude/worktrees/x/src/shared/lib/a.ts",
    ".claude/plans/x/a.ts",
    "design-system/dist/react/Button/Button.js",
    "src-tauri/gen/a.js",
  ])("%s は見ない", async (file) => {
    expect(await eslint.isPathIgnored(file)).toBe(true);
  });

  test("src は見る", async () => {
    expect(await eslint.isPathIgnored("src/shared/lib/turn.ts")).toBe(false);
  });
});

describe("全角の空白", () => {
  test("JSX の文字列では落ちる", async () => {
    expect(
      await rulesHit(`export const A = () => <p>同　銀</p>;\n`, "src/shared/ui/x.tsx"),
    ).toContain("no-irregular-whitespace");
  });

  test("コメントと複数行の文字列では落ちない", async () => {
    const code = "// 同　銀\nexport const a = `同　銀`;\n";
    expect(await rulesHit(code, "src/shared/lib/x.ts")).toEqual([]);
  });
});

describe("コンポーネントの書き方", () => {
  const SYNTAX = "no-restricted-syntax";
  const hits = (code: string) => rulesHit(code, "src/shared/ui/x.tsx");

  test.each([
    ["アロー関数のコンポーネント", `export const A = () => <i />;`],
    ["memo の中のアロー関数", `export const A = memo(() => <i />);`],
    ["interface", `interface A { a: 1 }`],
    ["export した interface", `export interface A { a: 1 }`],
    ["React の名前空間の型", `export type A = React.ReactNode;`],
    ["React の既定の import", `import React from "react";`],
    ["後ろが null の三項演算子", `export const a = <p>{x ? <i /> : null}</p>;`],
    ["前が null の三項演算子", `export const a = <p>{x ? null : <i />}</p>;`],
    ["2文のハンドラ", `export const a = <p onClick={() => { f(); g(); }} />;`],
    [
      "エフェクトの後の state",
      `export function A() { useEffect(f); const [a] = useState(0); return <i>{a}</i>; }`,
    ],
    [
      "コンポーネントの後の補助の関数",
      `export function A() { return <i />; }\nfunction helper() {}`,
    ],
    ["forwardRef", `export const a = forwardRef(f);`],
    ["React.forwardRef", `export const a = React.forwardRef(f);`],
    ["data- と aria- ではない属性", `export const a = <p date-piece="pawn" />;`],
  ])("%s は落ちる", async (_name, code) => {
    expect(await hits(`${code}\n`)).toContain(SYNTAX);
  });

  test.each([
    ["memo の中の function", `export const A = memo(function A() { return <i />; });`],
    ["JSX を返さないアロー関数", `export const Pick = () => 1;`],
    [
      "コンポーネントではない定数の、引数のアロー関数",
      `const Rows = xs.map((x) => <i key={x} />);`,
    ],
    ["declare の中の interface", `declare global { interface Window { a: 1 } }`],
    ["名前の import", `import { useState } from "react";`],
    ["両方が要素の三項演算子", `export const a = <p>{x ? <i /> : <b />}</p>;`],
    ["1文のハンドラ", `export const a = <p onClick={() => { f(); }} />;`],
    [
      "エフェクトの前の state",
      `export function A() { const [a] = useState(0); useEffect(f); return <i>{a}</i>; }`,
    ],
    [
      "コンポーネントの前の補助の関数",
      `function helper() {}\nexport function A() { return <i />; }`,
    ],
    ["data- と aria- の属性", `export const a = <p data-piece="pawn" aria-label="歩" />;`],
  ])("%s は落ちない", async (_name, code) => {
    expect(await hits(`${code}\n`)).not.toContain(SYNTAX);
  });

  test("コンポーネントの中のコンポーネントは落ちる", async () => {
    const code = `export function A() { function B() { return <i />; } return <B />; }\n`;
    expect(await hits(code)).toContain("@eslint-react/no-nested-component-definitions");
  });

  test("コンポーネントの中の、大文字の値は落ちない", async () => {
    const code = `export function A() { const Icon = pick(); return <Icon />; }\n`;
    expect(await hits(code)).not.toContain("@eslint-react/no-nested-component-definitions");
  });

  test("テストのファイルには使用しない", async () => {
    const code = `export const A = () => <i />;\n`;
    expect(await rulesHit(code, "src/shared/ui/__tests__/x.test.tsx")).not.toContain(SYNTAX);
  });
});
