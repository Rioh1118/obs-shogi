import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

/**
 * Windows の release でアプリを起こしたとき、アプリのウィンドウのほかにコンソールのウィンドウを開かない。
 *
 * Windows は実行ファイルの subsystem が `console` だとコンソールを開く。
 * Rust の既定は `console` なので、属性を外すと release の配布物でコンソールのウィンドウが並ぶ。
 */
test("main.rs が release で Windows の subsystem を指定している", () => {
  const main = readFileSync(join(REPO_ROOT, "src-tauri", "src", "main.rs"), "utf8");
  expect(main).toMatch(
    /^#!\[cfg_attr\(not\(debug_assertions\), windows_subsystem = "windows"\)\]$/m,
  );
});

/**
 * エンジンを起こすたびに、Windows でコンソールのウィンドウを開かない。
 *
 * 本体がコンソールを持たないので、コンソールのプログラムであるエンジンを素で起こすと、Windows が
 * 新しいコンソールのウィンドウを割り当てる。手元の検証は macOS だけを通るので、`#[cfg(windows)]` の
 * 1行が消えても何も落ちない。Windows のテスト（`child.rs` の `on_windows`）は、親がウィンドウを
 * 持たない CI では付けなくても通りうるので、ソースでも見る。
 */
test("エンジンを起こすコマンドが Windows で CREATE_NO_WINDOW を付ける", () => {
  const child = readFileSync(join(REPO_ROOT, "src-tauri", "src", "engine", "child.rs"), "utf8");
  expect(child).toMatch(
    /^ {4}#\[cfg\(windows\)\]\n {4}command\.creation_flags\(CREATE_NO_WINDOW\);$/m,
  );
  expect(child).toMatch(/^const CREATE_NO_WINDOW: u32 = 0x0800_0000;$/m);
});
