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
