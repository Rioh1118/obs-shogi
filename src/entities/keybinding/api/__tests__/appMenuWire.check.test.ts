import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, rustFile } from "@/__tests__/walk";
import { APP_MENU_COMMANDS, menuAccelerators } from "@/entities/keybinding/model/appMenu";
import { defaultKeybindingsFor } from "@/entities/keybinding/model/defaultKeybindings";
import { COMMANDS } from "@/entities/keybinding/model/commands";

/**
 * macOS のメニューの項目の ID とイベント名が、Rust（`app_menu.rs`）と TS で一致していることを見る。
 *
 * どちらのコンパイラもこの境界を見ない。ID が割れると、項目を押しても操作が呼ばれないか、
 * 項目がいつまでも灰色のままになる。エラーは `update_app_menu` の失敗としてコンソールにしか出ない。
 */

const rust = readFileSync(rustFile("app_menu.rs"), "utf8");

describe("macOS のメニューの線", () => {
  it("操作の項目の ID と並びが揃い、どれもレジストリの操作", () => {
    const ids = [...rust.matchAll(/command\("([^"]+)", "[^"]+"\)/g)].map((m) => m[1]);

    expect(ids).toEqual([...APP_MENU_COMMANDS]);
    expect(ids.filter((id) => !(id in COMMANDS))).toEqual([]);
  });

  it("項目を押したときのイベント名が揃っている", () => {
    const rustName = /pub const COMMAND_EVENT: &str = "([^"]+)"/.exec(rust)?.[1];
    const tsName = /const EVT_APP_MENU_COMMAND = "([^"]+)"/.exec(
      readFileSync(join(REPO_ROOT, "src/entities/keybinding/api/appMenu.ts"), "utf8"),
    )?.[1];

    expect(rustName).toBeDefined();
    expect(tsName).toBe(rustName);
  });

  it("既定の割り当てから出すキーの書き方は、どれも Rust のテストが muda で読めることを見ている", () => {
    // 読めない書き方は Tauri が黙って捨て、項目の右にキーが出ないだけになる。
    // 書き方を変えたら、Rust の `the_pages_accelerators_are_readable_by_muda` の一覧にも足すこと
    const body = /fn the_pages_accelerators_are_readable_by_muda\(\) \{([\s\S]*?)\n {4}\}/.exec(
      rust,
    )?.[1];
    expect(body).toBeDefined();
    const checked = new Set([...body!.matchAll(/"([^"]+)"/g)].map((m) => m[1]));

    const sent = Object.values(menuAccelerators(defaultKeybindingsFor("macos"))).filter(
      (accelerator): accelerator is string => accelerator !== null,
    );
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter((accelerator) => !checked.has(accelerator))).toEqual([]);
  });
});
