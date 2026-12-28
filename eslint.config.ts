import { includeIgnoreFile } from "@eslint/compat";
import js from "@eslint/js";
import eslintReact from "@eslint-react/eslint-plugin";
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import { importX } from "eslint-plugin-import-x";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import unicorn from "eslint-plugin-unicorn";
import type { Linter } from "eslint";
import { defineConfig } from "eslint/config";
import globals from "globals";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tseslint from "typescript-eslint";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const LAYERS_TOP_DOWN = [
  "app",
  "pages",
  "widgets",
  "features",
  "entities",
  "shared",
] as const;
type Layer = (typeof LAYERS_TOP_DOWN)[number];

const RELATIVE_IMPORT = {
  regex: String.raw`^\.{1,2}(/|$)`,
  message:
    "src/ の中の import は `@/` から書くこと（同じディレクトリでも）。相対パスはレイヤ規則を素通りする。",
};

function upperLayers(layer: Layer) {
  const depth = LAYERS_TOP_DOWN.indexOf(layer);
  return {
    group: LAYERS_TOP_DOWN.slice(0, depth).map((upper) => `@/${upper}/**`),
    message: `${layer} から上位レイヤへの import は禁止。共有したい型やロジックは共有できる位置まで下げること。`,
  };
}

const srcAliasOnly: Linter.Config = {
  files: ["src/**/*.{ts,tsx}"],
  rules: { "no-restricted-imports": ["error", { patterns: [RELATIVE_IMPORT] }] },
};

// ESLint は、同じファイルに一致する設定が2つ以上ある場合に、規則のオプションを結合しないで、
// 後の設定のオプションだけを使用する。
const layerBoundaries = LAYERS_TOP_DOWN.slice(1).map((layer): Linter.Config => ({
  files: [`src/${layer}/**/*.{ts,tsx}`],
  rules: {
    "no-restricted-imports": ["error", { patterns: [RELATIVE_IMPORT, upperLayers(layer)] }],
  },
}));

const sliceSelfBarrels = (["entities", "features", "widgets"] as const).flatMap((layer) => {
  const dir = path.resolve(__dirname, "src", layer);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e): Linter.Config => ({
      files: [`src/${layer}/${e.name}/**/*.{ts,tsx}`],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [RELATIVE_IMPORT, upperLayers(layer)],
            paths: [
              {
                name: `@/${layer}/${e.name}`,
                message:
                  "自スライスの barrel を中から読まない。実体のモジュールを直接 import すること（循環の種になる）。",
              },
            ],
          },
        ],
      },
    }));
});

const NO_APP_LAYERS = {
  group: LAYERS_TOP_DOWN.map((layer) => `@/${layer}/**`),
  message: "src/__tests__ はレイヤに依存しない検査だけを置く場所。アプリのコードを import しない。",
};

const layerFreeTests: Linter.Config = {
  files: ["src/__tests__/**/*.{ts,tsx}"],
  rules: {
    "no-restricted-imports": ["error", { patterns: [RELATIVE_IMPORT, NO_APP_LAYERS] }],
  },
};

const FROM_OXLINT_CORRECTNESS: Linter.RulesRecord = {
  "no-caller": "error",
  "no-eval": "error",
  "no-iterator": "error",
  "no-unassigned-vars": "error",
  "no-useless-rename": "error",
  "@typescript-eslint/no-unnecessary-parameter-property-assignment": "error",
  "@typescript-eslint/no-useless-empty-export": "error",
  "unicorn/no-await-in-promise-methods": "error",
  "unicorn/no-empty-file": "error",
  "unicorn/no-invalid-fetch-options": "error",
  "unicorn/no-invalid-remove-event-listener": "error",
  "unicorn/no-new-array": "error",
  "unicorn/no-single-promise-in-promise-methods": "error",
  "unicorn/no-thenable": "error",
  "unicorn/no-unnecessary-await": "error",
  "unicorn/no-useless-fallback-in-spread": "error",
  "unicorn/no-useless-length-check": "error",
  "unicorn/no-useless-spread": "error",
  "unicorn/prefer-set-size": "error",
  "unicorn/prefer-string-starts-ends-with": "error",
  "@eslint-react/no-missing-key": "error",
  "@eslint-react/jsx-no-children-prop": "error",
  "@eslint-react/no-direct-mutation-state": "error",
  "@eslint-react/no-set-state-in-component-did-mount": "error",
  "@eslint-react/no-set-state-in-component-did-update": "error",
  "@eslint-react/no-set-state-in-component-will-update": "error",
  "@eslint-react/no-unsafe-component-will-mount": "error",
  "@eslint-react/no-unsafe-component-will-receive-props": "error",
  "@eslint-react/no-unsafe-component-will-update": "error",
  "@eslint-react/dom-no-dangerously-set-innerhtml-with-children": "error",
  "@eslint-react/dom-no-find-dom-node": "error",
  "@eslint-react/dom-no-render-return-value": "error",
  "@eslint-react/dom-no-void-elements-with-children": "error",
};

// tauri-plugin-dialog は、起動時に、`window.confirm` を Promise を返す関数に、`window.alert` を
// ダイアログが閉じるのを待たないで返る関数に置き換える（2.9.0 の `src/init-iife.js`）。
const OS_DIALOG_NAMES = ["confirm", "alert", "prompt"] as const;
const OS_DIALOG_MESSAGE =
  "OS のダイアログ（confirm / alert / prompt）を使わない。確認は `@/shared/ui/ConfirmDialog`、知らせは通知（`useNotify`）で出す。";

const HAS_JSX = ":has(:matches(JSXElement, JSXFragment))";
const COMPONENT_NAME = "/^[A-Z]/";
const EXPORTED_COMPONENT = `:matches(ExportNamedDeclaration, ExportDefaultDeclaration)[declaration.type="FunctionDeclaration"][declaration.id.name=${COMPONENT_NAME}]`;

const COMPONENT_SYNTAX = [
  {
    selector: [
      `VariableDeclarator[id.name=${COMPONENT_NAME}] > ArrowFunctionExpression${HAS_JSX}`,
      `VariableDeclarator[id.name=${COMPONENT_NAME}] > CallExpression:matches([callee.name="memo"], [callee.property.name="memo"]) > ArrowFunctionExpression${HAS_JSX}`,
    ].join(", "),
    message: "コンポーネントは function で宣言する。memo で囲む場合も同じ（docs/rules/ts.md）。",
  },
  {
    selector: ":matches(Program, Program > ExportNamedDeclaration) > TSInterfaceDeclaration",
    message: "オブジェクトの型は type で定義する（docs/rules/ts.md）。",
  },
  {
    selector:
      ':matches(TSQualifiedName[left.name="React"], ImportDeclaration[source.value="react"] > ImportDefaultSpecifier)',
    message: 'React の型は、import type { ReactNode } from "react" のように名前で import する。',
  },
  {
    selector:
      "JSXExpressionContainer > ConditionalExpression:matches([consequent.raw='null'], [alternate.raw='null'])",
    message: "一方だけを表示する条件付きレンダーは && で記載する（docs/rules/ts.md）。",
  },
  {
    selector:
      "JSXAttribute[name.name=/^on[A-Z]/] > JSXExpressionContainer > ArrowFunctionExpression > BlockStatement[body.length>1]",
    message: "2文以上のイベントハンドラは、名前を付けて JSX の外部に記載する（docs/rules/ts.md）。",
  },
  {
    selector:
      'ExpressionStatement[expression.callee.name="useEffect"] ~ VariableDeclaration > VariableDeclarator[init.callee.name=/^use(State|Reducer)$/]',
    message: "state はエフェクトより前に宣言する（docs/rules/ts.md）。",
  },
  {
    selector: `${EXPORTED_COMPONENT} ~ FunctionDeclaration`,
    message: "補助の関数は、コンポーネントより前に宣言する（docs/rules/ts.md）。",
  },
  {
    selector:
      'CallExpression:matches([callee.name="forwardRef"], [callee.property.name="forwardRef"])',
    message: "ref は props で受け取る（docs/rules/ts.md）。",
  },
  {
    selector: "JSXAttribute[name.name=/^(?!data-|aria-).*-/]",
    message:
      "ハイフンを含む属性は data- または aria- で開始する。他の名前は、型検査に合格して、属性が付かない。",
  },
];

const componentSyntax: Linter.Config = {
  files: ["src/**/*.{ts,tsx}"],
  ignores: ["src/**/__tests__/**", "src/**/*.test.{ts,tsx}"],
  rules: {
    "no-restricted-syntax": ["error", ...COMPONENT_SYNTAX],
    "@eslint-react/no-nested-component-definitions": "error",
  },
};

export default defineConfig(
  includeIgnoreFile(path.resolve(__dirname, ".gitignore")),
  {
    ignores: ["**/dist/**", "src-tauri/**", "**/node_modules/**"],
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "import-x": importX,
      // eslint-plugin-react-hooks の `configs` の型は、ESLint 10 の `Plugin` 型に代入できない。
      "react-hooks": { rules: reactHooks.rules },
      "react-refresh": reactRefresh,
      unicorn,
      ...eslintReact.configs.all.plugins,
    },
    settings: {
      // eslint-plugin-import-x の既定の値は `.js` だけなので、`import-x/no-cycle` が TypeScript のファイルを検査しない。
      "import-x/extensions": [".ts", ".tsx", ".js", ".mjs", ".cjs"],
      "import-x/parsers": { "@typescript-eslint/parser": [".ts", ".tsx"] },
      "import-x/resolver-next": [
        createTypeScriptImportResolver({ project: path.resolve(__dirname, "tsconfig.app.json") }),
      ],
    },
    rules: {
      "import-x/no-cycle": "error",
      "no-restricted-globals": [
        "error",
        ...OS_DIALOG_NAMES.map((name) => ({ name, message: OS_DIALOG_MESSAGE })),
      ],
      "no-restricted-properties": [
        "error",
        ...["window", "globalThis", "self"].flatMap((object) =>
          OS_DIALOG_NAMES.map((property) => ({ object, property, message: OS_DIALOG_MESSAGE })),
        ),
      ],
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
        },
      ],
      // 棋譜の表記（例: `同　銀`）は、全角の空白を含む。
      "no-irregular-whitespace": ["error", { skipComments: true, skipTemplates: true }],
      // この規則が要求する `new Error(message, { cause })` の型は、ES2022 の lib にある。`tsconfig.app.json` の lib は ES2020 である。
      "preserve-caught-error": "off",
      ...FROM_OXLINT_CORRECTNESS,
    },
  },
  srcAliasOnly,
  ...layerBoundaries,
  ...sliceSelfBarrels,
  layerFreeTests,
  componentSyntax,
);
