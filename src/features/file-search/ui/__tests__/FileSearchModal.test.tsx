// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { HeaderRead, HeaderRequest } from "@/entities/kifu-headers";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * 棋譜検索の振る舞い。打つ・選ぶ・開く・閉じるを、入力欄へのキーだけで通す。
 *
 * ヘッダの読み込みは差し替え、解くのはテストの側。読み込みの途中でも名前で当たることと、
 * 読み込んだ後に欄で当たることを、同じモーダルで見るため。
 */

const closeModal = vi.fn();
const selectNodeByAbsPath = vi.fn();
const urlParams: { modal: string | undefined } = { modal: "file-search" };

vi.mock(
  "@/shared/lib/router/useURLParams",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/shared/lib/router/useURLParams")>()),
      useURLParams: (() => ({
        params: urlParams,
        closeModal,
        openModal: vi.fn(),
      })) as unknown as typeof import("@/shared/lib/router/useURLParams").useURLParams,
    }) satisfies typeof import("@/shared/lib/router/useURLParams"),
);

vi.mock(
  "@/entities/game",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/game")>()),
      useGame: (() => ({
        state: { loadedAbsPath: "/ws/プロ/2024/b.kif" },
      })) as unknown as typeof import("@/entities/game").useGame,
    }) satisfies typeof import("@/entities/game"),
);

const file = (path: string, name: string): FileTreeNode => ({
  id: path,
  name,
  path,
  isDirectory: false,
  lastModified: new Date(1000),
  size: 10,
});

const tree: FileTreeNode = {
  id: "/ws",
  name: "ws",
  path: "/ws",
  isDirectory: true,
  children: [
    {
      id: "/ws/プロ",
      name: "プロ",
      path: "/ws/プロ",
      isDirectory: true,
      children: [
        {
          id: "/ws/プロ/2024",
          name: "2024",
          path: "/ws/プロ/2024",
          isDirectory: true,
          children: [
            file("/ws/プロ/2024/a.kif", "王座戦_藤井聡太_永瀬拓矢.kif"),
            file("/ws/プロ/2024/b.kif", "王位戦_甲_乙.kif"),
          ],
        },
      ],
    },
  ],
};

vi.mock(
  "@/entities/file-tree",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/file-tree")>()),
      useFileTree: (() => ({
        fileTree: tree,
        selectNodeByAbsPath,
      })) as unknown as typeof import("@/entities/file-tree").useFileTree,
    }) satisfies typeof import("@/entities/file-tree"),
);

let resolveHeaders: (reads: HeaderRead[]) => void = () => {};
const readKifuHeaders = vi.fn(
  (_rootDir: string, _requests: readonly HeaderRequest[]) =>
    new Promise<HeaderRead[]>((resolve) => {
      resolveHeaders = resolve;
    }),
);

vi.mock(
  "@/entities/kifu-headers",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/kifu-headers")>()),
      readKifuHeaders,
    }) satisfies typeof import("@/entities/kifu-headers"),
);

const { default: FileSearchModal } = await import("../FileSearchModal");
const { useKeybindingReceiver } = await import("@/entities/keybinding");

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

function input(): HTMLInputElement {
  return screen.getByRole("combobox") as HTMLInputElement;
}

function type(text: string) {
  fireEvent.change(input(), { target: { value: text } });
}

function key(k: string, init: Partial<KeyboardEventInit> = {}) {
  fireEvent.keyDown(input(), { key: k, ...init });
}

function selectedText(): string {
  return screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true")!
    .textContent!;
}

async function finishLoading() {
  await act(async () => {
    resolveHeaders([
      {
        status: "read",
        stamp: "a-1",
        path: "/ws/プロ/2024/a.kif",
        fields: [
          ["開始日時", "2024/09/01 10:00:00"],
          ["棋戦", "第72期王座戦"],
          ["先手", "藤井聡太"],
          ["後手", "永瀬拓矢"],
          ["戦型", "角換わり"],
        ],
      },
      {
        status: "failed",
        path: "/ws/プロ/2024/b.kif",
        error: { code: "kifu_parse_failed", message: "x" },
      },
    ]);
  });
}

beforeEach(() => {
  urlParams.modal = "file-search";
  selectNodeByAbsPath.mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("棋譜検索", () => {
  test("開くとフォーカスは入力欄にあり、ツリーの棋譜のヘッダを1回で読みに行く", () => {
    render(<FileSearchModal />);
    expect(document.activeElement).toBe(input());
    expect(readKifuHeaders).toHaveBeenCalledTimes(1);
    expect(readKifuHeaders).toHaveBeenCalledWith("/ws", [
      { path: "/ws/プロ/2024/a.kif", stamp: null },
      { path: "/ws/プロ/2024/b.kif", stamp: null },
    ]);
    expect(screen.getByRole("status").textContent).toBe("棋譜の情報を読み込み中…");
    expect(screen.getByText("2局")).toBeTruthy();
  });

  test("モーダルは上端を止める置き方で開き、上限を宣言する class を持つ（打つたびに入力欄が上下しない）", () => {
    render(<FileSearchModal />);
    const root = screen.getByRole("dialog").closest(".modal");
    expect(root?.classList.contains("modal--anchor-top")).toBe(true);
    expect(root?.classList.contains("file-search-modal")).toBe(true);
  });

  test("読み込みの途中でも名前とフォルダ名で当たり、読み終えると対局者でも当たる", async () => {
    render(<FileSearchModal />);
    type("永瀬");
    // ファイル名に「永瀬拓矢」がある
    expect(screen.getAllByRole("option")).toHaveLength(1);
    type("角換わり");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText(/読み込んでいる途中なので/)).toBeTruthy();

    await finishLoading();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(selectedText()).toContain("藤井聡太");
    expect(screen.getByText(/読み込めなかった棋譜が 1局あります/)).toBeTruthy();
  });

  test("↓ ↑ は端で反対の端へ回り、選んだ行を aria-activedescendant が指す", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("プロ");
    const first = selectedText();
    key("ArrowDown");
    expect(selectedText()).not.toBe(first);
    key("ArrowDown");
    expect(selectedText()).toBe(first);
    key("ArrowUp");
    expect(selectedText()).not.toBe(first);
    const active = input().getAttribute("aria-activedescendant");
    expect(document.getElementById(active!)?.getAttribute("aria-selected")).toBe("true");
  });

  test.each([
    ["macOS", "Macintosh; Intel Mac OS X 10_15_7", true],
    ["Windows", "Windows NT 10.0; Win64; x64", false],
  ])("%s: ⌃N・⌃P で行が移るのは macOS だけ", async (_, agent, moves) => {
    const userAgent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    onTestFinished(() => userAgent.mockRestore());
    render(<KeybindingReceiver />);
    render(<FileSearchModal />);
    await finishLoading();
    type("プロ");
    const first = selectedText();

    key("n", { code: "KeyN", ctrlKey: true });
    expect(selectedText() !== first).toBe(moves);
    key("p", { code: "KeyP", ctrlKey: true });
    expect(selectedText()).toBe(first);
  });

  test("修飾キーを足した ↓ では行が移らない", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("プロ");
    const first = selectedText();

    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      key("ArrowDown", { [modifier]: true });
      expect(selectedText()).toBe(first);
    }
  });

  test("Enter で選んだ行の棋譜を開いて閉じる。盤に載っていない棋譜は開き直させる", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("藤井");
    key("Enter");
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/ws/プロ/2024/a.kif", { forceReopen: true });
    expect(closeModal).toHaveBeenCalledWith({ skipReturn: true });
  });

  test("一覧が前の語の結果のまま Enter を押しても、前の語の棋譜を開かず、打った語の棋譜を開く", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("王位");
    expect(selectedText()).toContain("王位戦");
    // 1つの act の中では、遅らせた照合が走る前に Enter が届く
    act(() => {
      type("藤井");
      key("Enter");
    });
    expect(selectNodeByAbsPath).toHaveBeenCalledTimes(1);
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/ws/プロ/2024/a.kif", { forceReopen: true });
  });

  test("ツリーに無い棋譜は開けないと言い、閉じない", async () => {
    selectNodeByAbsPath.mockReturnValue(false);
    render(<FileSearchModal />);
    await finishLoading();
    type("藤井");
    key("Enter");
    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.getByText("この棋譜を開けません")).toBeTruthy();
  });

  test("日本語入力の変換中の Enter では開かない", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("藤井");
    key("Enter", { isComposing: true });
    key("Enter", { keyCode: 229 });
    expect(selectNodeByAbsPath).not.toHaveBeenCalled();
  });

  test("Esc は語があれば語を消し、無ければモーダルを閉じる", () => {
    render(<FileSearchModal />);
    type("藤井");
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(input().value).toBe("");
    expect(closeModal).not.toHaveBeenCalled();
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("開き直すと前に読んだ欄ですぐ当たり、全部を読み直して置き換える。語は空に戻る", async () => {
    const { rerender } = render(<FileSearchModal />);
    await finishLoading();
    urlParams.modal = undefined;
    rerender(<FileSearchModal />);
    urlParams.modal = "file-search";
    rerender(<FileSearchModal />);

    // 開くたびに全部を問い合わせる。読めた棋譜には前の stat の値を添え、読めなかった棋譜には添えない
    expect(readKifuHeaders).toHaveBeenCalledTimes(2);
    expect(readKifuHeaders).toHaveBeenLastCalledWith("/ws", [
      { path: "/ws/プロ/2024/a.kif", stamp: "a-1" },
      { path: "/ws/プロ/2024/b.kif", stamp: null },
    ]);
    expect(input().value).toBe("");
    // 棋戦はヘッダにしか無い。ファイル名で当たらない語で、前に読んだ欄が使われていることを見る
    type("第72期");
    expect(screen.getAllByRole("option")).toHaveLength(1);

    await act(async () => {
      resolveHeaders([
        {
          status: "read",
          stamp: null,
          path: "/ws/プロ/2024/a.kif",
          fields: [
            ["先手", "羽生善治"],
            ["後手", "永瀬拓矢"],
          ],
        },
        { status: "read", stamp: null, path: "/ws/プロ/2024/b.kif", fields: [] },
      ]);
    });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    type("羽生");
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });
});

describe("変わっていない棋譜", () => {
  test("開き直して変わっていないと返った棋譜は、前に読んだ欄で当たり続ける", async () => {
    const { rerender } = render(<FileSearchModal />);
    await finishLoading();
    urlParams.modal = undefined;
    rerender(<FileSearchModal />);
    urlParams.modal = "file-search";
    rerender(<FileSearchModal />);

    await act(async () => {
      resolveHeaders([
        { status: "unchanged", path: "/ws/プロ/2024/a.kif" },
        {
          status: "failed",
          path: "/ws/プロ/2024/b.kif",
          error: { code: "kifu_parse_failed", message: "x" },
        },
      ]);
    });
    type("第72期");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.queryByText("棋譜の情報を読み込み中…")).toBeNull();
  });
});

describe("タグ（kifu-metadata.md の第3）", () => {
  async function loadWithTags() {
    await act(async () => {
      resolveHeaders([
        {
          status: "read",
          stamp: null,
          path: "/ws/プロ/2024/a.kif",
          fields: [
            ["先手", "藤井聡太"],
            ["後手", "永瀬拓矢"],
            ["tags", "研究,名局"],
          ],
        },
        { status: "read", stamp: null, path: "/ws/プロ/2024/b.kif", fields: [["先手", "甲"]] },
      ]);
    });
  }
  const detail = (name: string) => {
    const dt = [...document.querySelectorAll(".file-search__detail dt")].find(
      (d) => d.textContent === name,
    );
    return dt?.nextElementSibling?.textContent;
  };

  test("ヘッダの `tags` にあるタグで引ける（AC-M35・AC-M37 の検索の側）", async () => {
    render(<FileSearchModal />);
    await loadWithTags();

    type("名局");

    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(selectedText()).toContain("藤井聡太");
  });

  test("選んだ行の情報に、タグを「 / 」でつないで出す。無ければ「—」（AC-M36）", async () => {
    render(<FileSearchModal />);
    await loadWithTags();

    type("藤井");
    expect(detail("タグ")).toBe("研究 / 名局");

    type("王位戦");
    expect(detail("タグ")).toBe("—");
  });

  test("入力欄の見本の文字と、何も打っていないときの案内にタグを入れる", () => {
    render(<FileSearchModal />);

    expect(input().placeholder).toBe("対局者・棋戦・対局日・戦型・タグ・フォルダ名");
    expect(
      screen.getByText(/^対局者・棋戦・対局日・戦型・タグ・フォルダ名・ファイル名を入力すると/),
    ).toBeTruthy();
  });
});

describe("下の行の案内（AC-K35）", () => {
  const hint = () => document.querySelector(".file-search__keys span")?.textContent;

  test("固定でないキーを割り当てから作り、ファイルで足したキーが出る", () => {
    render(<FileSearchModal />);
    // テストの WebView は Linux として動くので、既定では「次の行へ」「前の行へ」に固定でないキーが無い
    expect(hint()).toBe("↑↓ 選択");

    act(() => {
      adoptKeybindingsFile({
        stage: "read",
        version: 1,
        entries: [{ command: "fileSearch.selectNext", key: "ctrl+j" }],
      });
    });
    expect(hint()).toBe("↑↓ 選択（Ctrl+J も）");
  });
});
