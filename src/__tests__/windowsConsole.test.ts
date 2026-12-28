import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

test("main.rs が release で Windows の subsystem を指定している", () => {
  const main = readFileSync(join(REPO_ROOT, "src-tauri", "src", "main.rs"), "utf8");
  expect(main).toMatch(
    /^#!\[cfg_attr\(not\(debug_assertions\), windows_subsystem = "windows"\)\]$/m,
  );
});

test("エンジンを起こすコマンドが Windows で CREATE_NO_WINDOW を付ける", () => {
  const source = readFileSync(join(REPO_ROOT, "src-tauri", "src", "engine", "process.rs"), "utf8");
  expect(source).toMatch(
    /^ {4}#\[cfg\(windows\)\]\n {4}command\.creation_flags\(CREATE_NO_WINDOW\);$/m,
  );
  expect(source).toMatch(/^const CREATE_NO_WINDOW: u32 = 0x0800_0000;$/m);
});
