// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";

import { KIFU_FORMAT_OPTIONS } from "@/entities/kifu/model/kifu";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import type { FileTreeNode } from "@/entities/file-tree";

const tree = vi.hoisted(() => ({ fileTree: null as FileTreeNode | null }));
vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  const mocked = {
    ...actual,
    useFileTree: () => tree as unknown as ReturnType<typeof actual.useFileTree>,
  };
  return mocked satisfies typeof import("@/entities/file-tree");
});

const { default: WelcomeScreen } = await import("@/pages/WelcomeScreen");

function node(name: string, children?: FileTreeNode[]): FileTreeNode {
  return {
    id: name,
    name,
    path: `/ws/${name}`,
    isDirectory: children !== undefined,
    children,
  } as FileTreeNode;
}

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
  tree.fileTree = null;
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

  test("棋譜が1つもなければ、読み込める形式を示して作成を勧める", () => {
    tree.fileTree = node("ws", [node("空のフォルダ", [])]);
    mount();

    expect(screen.getByRole("heading").textContent).toBe("このフォルダには、まだ棋譜がありません");
    for (const option of KIFU_FORMAT_OPTIONS) {
      expect(screen.getByText(new RegExp(`\\.${option.value}`))).toBeTruthy();
    }
  });

  test("中のフォルダに棋譜があれば、一覧から選ばせる", () => {
    tree.fileTree = node("ws", [node("実戦", [node("a.kif")])]);
    mount();

    expect(screen.getByRole("heading").textContent).toBe("左の一覧から棋譜を選択してください");
  });

  test("一覧を読み込んでいる間は、棋譜がないと表示しない", () => {
    mount();

    expect(screen.getByRole("heading").textContent).toBe("左の一覧から棋譜を選択してください");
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
