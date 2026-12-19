import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * Rust と画面（WASM）が同じ版の oxshogi を、登録所から使う（移行の自動の比べの11）。
 *
 * 局面検索の当たりは Rust の索引が付けた位置で、画面はそれを WASM の読み手で開く。読み手か
 * 位置の付け方が違う版だと、当たりから開いた局面が引いた局面とずれる。
 */
function cargoLockEntry(name: string): { version: string; source: string } {
  const lock = readFileSync(join(REPO_ROOT, "src-tauri", "Cargo.lock"), "utf8");
  const entries = lock
    .split("[[package]]")
    .filter((block) => new RegExp(`^name = "${name}"$`, "m").test(block));
  expect(entries, `Cargo.lock に ${name} が1つだけある`).toHaveLength(1);
  const field = (key: string) =>
    new RegExp(`^${key} = "([^"]*)"$`, "m").exec(entries[0])?.[1] ?? "";
  return { version: field("version"), source: field("source") };
}

function npmLockEntry(name: string): { version: string; resolved: string } {
  const lock = JSON.parse(readFileSync(join(REPO_ROOT, "package-lock.json"), "utf8")) as {
    packages: Record<string, { version?: string; resolved?: string }>;
  };
  const entry = lock.packages[`node_modules/${name}`];
  return { version: entry?.version ?? "", resolved: entry?.resolved ?? "" };
}

describe("Rust と WASM の oxshogi", () => {
  const rust = cargoLockEntry("oxshogi");
  const npm = npmLockEntry("oxshogi");

  test("同じ版", () => {
    expect(rust.version).not.toBe("");
    expect(npm.version).toBe(rust.version);
  });

  test("どちらも登録所から", () => {
    expect(rust.source).toBe("registry+https://github.com/rust-lang/crates.io-index");
    expect(npm.resolved).toMatch(
      /^https:\/\/registry\.npmjs\.org\/oxshogi\/-\/oxshogi-[0-9.]+\.tgz$/,
    );
  });

  test("package.json は版を範囲なしで書く", () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies.oxshogi).toBe(rust.version);
  });
});
