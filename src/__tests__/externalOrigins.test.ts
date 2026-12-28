import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { INDEX_HTML, REPO_ROOT, SRC, TAURI_CONF, scssFiles } from "@/__tests__/walk";

const EXTERNAL = /^(?:https?:)?\/\//;

const HTML_URL_ATTR = /\b(?:href|src)\s*=\s*"([^"]*)"/g;

const CSS_URL = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;

type Ref = { where: string; url: string };

function htmlRefs(): Ref[] {
  const source = readFileSync(INDEX_HTML, "utf8");
  return [...source.matchAll(HTML_URL_ATTR)].map((m) => ({ where: "index.html", url: m[1] }));
}

function scssRefs(): Ref[] {
  return scssFiles(SRC).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    return [...source.matchAll(CSS_URL)].map((m) => ({
      where: relative(REPO_ROOT, file),
      url: m[1],
    }));
  });
}

describe("配布物が読めない外部オリジンに依存しない", () => {
  const refs = [...htmlRefs(), ...scssRefs()];

  it("URL を実際に拾えている", () => {
    expect(htmlRefs().length, "index.html から href/src を1つも拾えていない").toBeGreaterThan(1);
  });

  it("index.html と SCSS に外部オリジンが無い", () => {
    const external = refs.filter((ref) => EXTERNAL.test(ref.url));

    expect(
      external.map((ref) => `${ref.where}: ${ref.url}`),
      [
        "配布物の CSP は外部オリジンを許していない（dev だけで効く指定になる）。",
        "書体を足したいなら @fontsource で同梱して src/main.tsx から import する。",
      ].join("\n"),
    ).toEqual([]);
  });

  it("CSP がアプリの外のオリジンを許していない", () => {
    const conf = JSON.parse(readFileSync(TAURI_CONF, "utf8")) as {
      app?: { security?: { csp?: string } };
    };
    const csp = conf.app?.security?.csp;

    expect(csp, "app.security.csp が無い").toBeTypeOf("string");

    const hosts = [...(csp ?? "").matchAll(/(?:https?:)?\/\/[^\s;]+/g)].map((m) => m[0]);
    expect(hosts, "CSP に外部オリジンを足すなら、上の検査の前提が崩れる").toEqual([
      // Tauri が、Windows の WebView2 で、コマンドを受け取る URL である。アプリの外部には接続しない。
      "http://ipc.localhost",
    ]);
  });
});
