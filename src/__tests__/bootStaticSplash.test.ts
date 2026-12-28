import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import postcss from "postcss";
import * as sass from "sass";
import { describe, expect, it } from "vitest";
import { INDEX_HTML, SRC, TAURI_CONF } from "@/__tests__/walk";

// Sass の `compile` は、Vite のエイリアス（`@/`）を解決しない。
const importer = {
  findFileUrl(url: string): URL | null {
    return url.startsWith("@/") ? pathToFileURL(join(SRC, url.slice(2))) : null;
  },
};

type Rules = Map<string, Map<string, string>>;

function collect(css: string): Rules {
  const rules: Rules = new Map();
  postcss.parse(css).walkRules((rule) => {
    for (const selector of rule.selectors) {
      const decls = rules.get(selector) ?? new Map<string, string>();
      rule.walkDecls((decl) => {
        decls.set(decl.prop, decl.value.trim());
      });
      rules.set(selector, decls);
    }
  });
  return rules;
}

function bootSplashRules(): Rules {
  const css = sass.compile(join(SRC, "widgets/boot-splash/ui/BootSplash.scss"), {
    importers: [importer],
  }).css;
  return collect(css);
}

function staticRules(): Rules {
  const html = readFileSync(INDEX_HTML, "utf8");
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  expect(styles.length, "index.html にインライン <style> が無い").toBe(1);
  return collect(styles[0]);
}

const MIRRORED = [
  [".boot-static", ".loading__container"],
  [".boot-static__content", ".loading__content"],
  [".boot-static__icon", ".loading__icon"],
  [".boot-static__text", ".loading__text"],
] as const;

// `position` と `inset` は、`body` の既定の余白の影響を受けない位置に、`.boot-static` を配置する指定である。
const STATIC_ONLY = new Set(["position", "inset"]);

function normalize(value: string): string {
  return value.replace(/(-?[\d.]+)rem/g, (_, n: string) => `${Number(n) * 10}px`);
}

describe("起動の1枚目が BootSplash と同じ絵を出す", () => {
  const splash = bootSplashRules();
  const boot = staticRules();

  it("両側の宣言を実際に拾えている", () => {
    expect(splash.size, "BootSplash.scss から規則を1つも拾えていない").toBeGreaterThan(3);
    expect(boot.size, "index.html の <style> から規則を1つも拾えていない").toBeGreaterThan(3);
  });

  for (const [staticSelector, splashSelector] of MIRRORED) {
    it(`${staticSelector} が ${splashSelector} と同じ値を持つ`, () => {
      const mine = boot.get(staticSelector);
      const theirs = splash.get(splashSelector);
      expect(mine, `${staticSelector} が index.html に無い`).toBeDefined();
      expect(theirs, `${splashSelector} が BootSplash.scss に無い`).toBeDefined();

      const mismatched = [...(mine ?? [])]
        .filter(([prop]) => !STATIC_ONLY.has(prop))
        .filter(([prop, value]) => normalize(value) !== normalize(theirs?.get(prop) ?? ""))
        .map(([prop, value]) => `${prop}: ${value} / ${splashSelector} は ${theirs?.get(prop)}`);

      expect(
        mismatched,
        [
          "起動の1枚目は React が着く前に出るので、バンドルされた CSS を待てない。",
          "片方だけ動かすと、絵が入れ替わる瞬間にちらつく。",
          "`rem` は 10 倍した px と比べている（html の基準は 62.5%）。",
        ].join("\n"),
      ).toEqual([]);
    });
  }

  it("コンテナのルールが起動の1枚目の外へ漏れていない", () => {
    const leaked = [...boot.keys()].filter((selector) =>
      /(^|[\s>+~])(html|body|\*|#root)([\s.:[]|$)/.test(selector),
    );
    expect(leaked, "React が置き換えた後も効き続ける").toEqual([]);
  });

  it("ウィンドウの初期色が背景の色と同じ", () => {
    const conf = JSON.parse(readFileSync(TAURI_CONF, "utf8")) as {
      app?: { windows?: { backgroundColor?: string }[] };
    };
    const windows = conf.app?.windows ?? [];
    expect(windows.length, "tauri.conf.json にウィンドウが無い").toBeGreaterThan(0);

    const surface = splash.get(".loading__container")?.get("background-color");
    expect(surface, "BootSplash.scss に背景の色が無い").toBeDefined();

    for (const window of windows) {
      expect(window.backgroundColor?.toLowerCase()).toBe(surface?.toLowerCase());
    }
  });
});
