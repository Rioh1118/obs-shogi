import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO_ROOT, SRC, tsFiles } from "@/__tests__/walk";
import { codeOf } from "@/__tests__/sourceText";

const CAPABILITIES_DIR = join(REPO_ROOT, "src-tauri", "capabilities");

const MODULE = "@tauri-apps/plugin-opener";

// TODO(#462): 識別子の一致ではなく、Tauri が capability を解決した結果を検査する。
const GRANTS: Record<string, string[]> = {
  "opener:default": ["openUrl", "revealItemInDir"],
  "opener:allow-open-path": ["openPath"],
  "opener:allow-open-url": ["openUrl"],
  "opener:allow-reveal-item-in-dir": ["revealItemInDir"],
  // 許可する URL の範囲だけを定義する権限である（tauri-plugin-opener の `permissions/allow-default-urls.toml`）。
  "opener:allow-default-urls": [],
};

const OPEN_PATH_PERMISSION = "opener:allow-open-path";

const PERMISSION = /["']opener:[a-z-]+["']/g;

const NAMED_IMPORT = new RegExp(
  String.raw`import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']${MODULE}["']`,
  "g",
);

const SPECIFIER = new RegExp(
  String.raw`(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']${MODULE}["']`,
  "g",
);

const IPC_PREFIX = "plugin:opener|";

const OPEN_PATH_CALLERS = new Map<string, string>();

const OPEN_URL_SCOPE = ["https://obs-shogi.com/*"];

const SCOPE_URL = /\burl"?\s*[:=]\s*["']([^"']*)["']/g;

function capabilityText(): [string, string][] {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? walk(path) : [path];
    });

  return walk(CAPABILITIES_DIR).map((file) => [
    relative(REPO_ROOT, file),
    readFileSync(file, "utf8"),
  ]);
}

function grantedIdentifiers(): [string, string][] {
  return capabilityText().flatMap(([file, text]) =>
    [...text.matchAll(PERMISSION)].map(
      (match) => [file, match[0].slice(1, -1)] as [string, string],
    ),
  );
}

function importedApis(): Map<string, string[]> {
  const found = new Map<string, string[]>();

  for (const path of tsFiles(SRC, { includeTests: false })) {
    const rel = relative(REPO_ROOT, path);
    const code = codeOf(readFileSync(path, "utf8"));

    const named = [...code.matchAll(NAMED_IMPORT)];

    expect(
      [...code.matchAll(SPECIFIER)].length,
      `${rel}: ${MODULE} を名前付き import 以外の形で読んでいる。何を呼んでいるかが走査から消える`,
    ).toBe(named.length);

    for (const match of named) {
      for (const raw of match[1].split(",")) {
        const name = raw
          .trim()
          .split(/\s+as\s+/)[0]
          .trim();
        if (!name) continue;
        found.set(name, [...(found.get(name) ?? []), rel]);
      }
    }
  }

  return found;
}

describe("opener の関数と capability", () => {
  test("本番のソースから関数を読めている", () => {
    expect(importedApis().size).toBeGreaterThan(0);
  });

  test("capability を読めている", () => {
    expect(capabilityText().length).toBeGreaterThan(0);
  });

  test("IPC の名前を直に叩いていない", () => {
    const offenders = tsFiles(SRC, { includeTests: false })
      .filter((path) => codeOf(readFileSync(path, "utf8")).includes(IPC_PREFIX))
      .map((path) => relative(REPO_ROOT, path))
      .sort();

    expect(
      offenders,
      `${IPC_PREFIX} を直に叩くと、JS のラッパも型もこの検査も通らない。ラッパ（${MODULE}）を使うこと`,
    ).toEqual([]);
  });

  test("capability の `opener:` の許可を全部読めている", () => {
    const unknown = grantedIdentifiers()
      .filter(([, identifier]) => !(identifier in GRANTS))
      .map(([file, identifier]) => `${file}: ${identifier}`)
      .sort();

    expect(unknown, "この検査の GRANTS に、その許可が解禁する関数を足すこと").toEqual([]);
  });

  test("呼んでいる関数には許可がある", () => {
    const granted = new Set(
      grantedIdentifiers().flatMap(([, identifier]) => GRANTS[identifier] ?? []),
    );
    const missing = [...importedApis()]
      .filter(([api]) => !granted.has(api))
      .map(([api, files]) => `${api}  ← ${files.join(", ")}`)
      .sort();

    expect(
      missing,
      "capability が許していない関数を呼んでいる。**型もビルドも通り、実機でだけ落ちる。**",
    ).toEqual([]);
  });

  test("誰も呼んでいない関数の許可を残さない", () => {
    const imported = importedApis();
    const unused = grantedIdentifiers()
      .filter(([, identifier]) => (GRANTS[identifier] ?? []).length > 0)
      .filter(([, identifier]) => !GRANTS[identifier].some((api) => imported.has(api)))
      .map(([file, identifier]) => `${file}: ${identifier}`)
      .sort();

    expect(unused, "呼び出し元が無い許可は落とすこと").toEqual([]);
  });

  test("`open_path` の許可と呼び出し元は、対で在るか対で無い", () => {
    const placed = grantedIdentifiers()
      .filter(([, identifier]) => identifier === OPEN_PATH_PERMISSION)
      .map(([file]) => file)
      .sort();

    if (OPEN_PATH_CALLERS.size === 0) {
      expect(
        placed,
        `呼び出し元が無いなら ${OPEN_PATH_PERMISSION} も置かない。場所を見せるだけなら revealItemInDir（ディレクトリでも通る）`,
      ).toEqual([]);
      return;
    }

    expect(
      placed.length,
      `${OPEN_PATH_PERMISSION} を capability に足すこと（呼び出し元が ${OPEN_PATH_CALLERS.size} 件ある）`,
    ).toBeGreaterThan(0);
  });

  test("`open_url` の scope は公式サイトの下だけを許す", () => {
    const urls = capabilityText()
      .flatMap(([, text]) => [...text.matchAll(SCOPE_URL)].map((match) => match[1]))
      .sort();

    expect(urls, "開いてよい URL を広げるなら、ここと scope を同じコミットで直すこと").toEqual(
      OPEN_URL_SCOPE,
    );
  });

  test("`openPath` の呼び出し元は、渡す値を書いている", () => {
    const callers = importedApis().get("openPath") ?? [];
    const undocumented = callers.filter((file) => !OPEN_PATH_CALLERS.has(file)).sort();

    expect(
      undocumented,
      "OPEN_PATH_CALLERS に、capability の allow のどの行に一致する値を渡すのかを書くこと",
    ).toEqual([]);

    const phantom = [...OPEN_PATH_CALLERS.keys()].filter((file) => !callers.includes(file)).sort();

    expect(phantom, "`openPath` を呼んでいないファイルが OPEN_PATH_CALLERS に残っている").toEqual(
      [],
    );
  });
});
