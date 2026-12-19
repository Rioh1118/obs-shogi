// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";

import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import WelcomeScreen from "@/pages/WelcomeScreen";

/**
 * 棋譜を開いていないときの画面。作る入口が作るモーダルを開くことと、
 * 並べる形式が作るフォームと同じ一覧から出ていること。
 */

let search = "";
function Probe() {
  search = useLocation().search;
  return null;
}

function mount() {
  return render(
    <MemoryRouter initialEntries={["/app?tesuu=3"]}>
      <Probe />
      <WelcomeScreen />
    </MemoryRouter>,
  );
}

afterEach(() => {
  search = "";
  forgetKeybindingsFile();
  cleanup();
});

describe("棋譜を開いていないときの画面", () => {
  test("「棋譜を作成」は保存先を決めずに作るモーダルを開く", () => {
    mount();

    fireEvent.click(screen.getByRole("button", { name: "棋譜を作成" }));

    const params = new URLSearchParams(search);
    expect(params.get("modal")).toBe("create-file");
    expect(params.has("dir")).toBe(false);
  });

  test("「対局を始める」は開始のダイアログを開く（AC-P1）", () => {
    mount();

    fireEvent.click(screen.getByRole("button", { name: "対局を始める" }));

    expect(new URLSearchParams(search).get("modal")).toBe("game-start");
  });

  test("作れる形式を、作るフォームと同じ一覧から並べる", () => {
    mount();

    for (const option of KIFU_FORMAT_OPTIONS) {
      expect(screen.getByText(`.${option.value}`)).toBeTruthy();
    }
  });
});

describe("「棋譜を作成」の説明のキー（AC-K35）", () => {
  test("既定のキーを出し、ファイルで外すと説明を出さない", async () => {
    mount();
    expect(screen.getByRole("button", { name: "棋譜を作成" }).title).toBe("棋譜を作成（Ctrl+N）");

    await act(async () => {
      adoptKeybindingsFile({
        stage: "read",
        version: 1,
        entries: [{ command: "-kifu.create", key: "mod+n" }],
      });
    });
    expect(screen.getByRole("button", { name: "棋譜を作成" }).title).toBe("");
  });
});
