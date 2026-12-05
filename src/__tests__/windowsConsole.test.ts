import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { REPO_ROOT } from "./walk";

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
