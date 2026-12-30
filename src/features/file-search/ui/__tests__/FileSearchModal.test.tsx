// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FileTreeNode } from "@/entities/file-tree";
import type { HeaderRead, HeaderRequest } from "@/entities/kifu-headers";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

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
      useLoadedKifuPath: () => "/ws/プロ/2024/b.kif",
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

const treeState: { current: FileTreeNode | null } = { current: tree };

vi.mock(
  "@/entities/file-tree",
  async (actual) =>
    ({
      ...(await actual<typeof import("@/entities/file-tree")>()),
      useFileTree: (() => ({
        fileTree: treeState.current,
        selectNodeByAbsPath,
      })) as unknown as typeof import("@/entities/file-tree").useFileTree,
    }) satisfies typeof import("@/entities/file-tree"),
);

let resolveHeaders: (reads: HeaderRead[]) => void = () => {};
let rejectHeaders: (error: Error) => void = () => {};
const readKifuHeaders = vi.fn(
  (_rootDir: string, _requests: readonly HeaderRequest[]) =>
    new Promise<HeaderRead[]>((resolve, reject) => {
      resolveHeaders = resolve;
      rejectHeaders = reject;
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

const { default: FileSearchModal } = await import("@/features/file-search/ui/FileSearchModal");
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

function selectedRow(): HTMLElement {
  return screen.getAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true")!;
}

function selectedText(): string {
  return selectedRow().querySelector(".file-search__title")!.textContent!;
}

function doubleClick(row: HTMLElement) {
  fireEvent.click(row, { detail: 1 });
  fireEvent.click(row, { detail: 2 });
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
  treeState.current = tree;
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
    expect(screen.getByRole("status").textContent).toBe(
      "あと 2局の情報を読み込んでいます。件数が増える場合があります。",
    );
    expect(screen.getByText("全 2件")).toBeTruthy();
  });

  test("モーダルは上端を止める置き方で開く（打つたびに入力欄が上下しない）", () => {
    render(<FileSearchModal />);
    const root = screen.getByRole("dialog").closest(".modal");
    expect(root?.classList.contains("modal--anchor-top")).toBe(true);
  });

  test("読み込みの途中でも名前とフォルダ名で当たり、読み終えると対局者でも当たる", async () => {
    render(<FileSearchModal />);
    type("永瀬");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    type("角換わり");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("「角換わり」に一致する棋譜は、まだ見つかっていません")).toBeTruthy();

    await finishLoading();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(selectedText()).toContain("藤井聡太");
    expect(screen.getByText(/^1局の情報を読み取れませんでした/)).toBeTruthy();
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
    act(() => {
      type("藤井");
      key("Enter");
    });
    expect(selectNodeByAbsPath).toHaveBeenCalledTimes(1);
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/ws/プロ/2024/a.kif", { forceReopen: true });
  });

  test("ツリーに無い棋譜は、名前を添えて開けないと言い、閉じない", async () => {
    selectNodeByAbsPath.mockReturnValue(false);
    render(<FileSearchModal />);
    await finishLoading();
    type("藤井");
    key("Enter");
    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(
      "「王座戦_藤井聡太_永瀬拓矢.kif」を開けません",
    );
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

  test("Esc で語を消しても、結果が消える前に選択を先頭へ移さない", () => {
    render(<FileSearchModal />);
    type("プロ");
    key("ArrowDown");
    const [first, second] = screen.getAllByRole("option");
    expect(second.getAttribute("aria-selected")).toBe("true");
    const observer = new MutationObserver(() => {});
    observer.observe(first, { attributes: true, attributeFilter: ["aria-selected"] });

    fireEvent.keyDown(input(), { key: "Escape" });

    expect(observer.takeRecords()).toHaveLength(0);
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  test("開き直すと前に読んだ欄ですぐ当たり、全部を読み直して置き換える。語は空に戻る", async () => {
    const { rerender } = render(<FileSearchModal />);
    await finishLoading();
    urlParams.modal = undefined;
    rerender(<FileSearchModal />);
    urlParams.modal = "file-search";
    rerender(<FileSearchModal />);

    expect(readKifuHeaders).toHaveBeenCalledTimes(2);
    expect(readKifuHeaders).toHaveBeenLastCalledWith("/ws", [
      { path: "/ws/プロ/2024/a.kif", stamp: "a-1" },
      { path: "/ws/プロ/2024/b.kif", stamp: null },
    ]);
    expect(input().value).toBe("");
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
    expect(screen.queryByText(/情報を読み込んでいます/)).toBeNull();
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

  test("選んだ行の情報に、タグを「、」でつないで出す。無ければ項目を出さない（AC-M36）", async () => {
    render(<FileSearchModal />);
    await loadWithTags();

    type("藤井");
    expect(detail("タグ")).toBe("研究、名局");

    type("王位戦");
    expect(detail("タグ")).toBeUndefined();
  });

  test("入力欄の見本の文字にタグを入れる", () => {
    render(<FileSearchModal />);

    expect(input().placeholder).toBe("対局者、棋戦、戦型、タグ、ファイル名");
    expect(screen.getByText("語を入力すると、棋譜を検索します")).toBeTruthy();
  });

  test("タグだけに当たった語は、選んだ行のタグで強調する", async () => {
    render(<FileSearchModal />);
    await loadWithTags();
    type("名局");

    expect(marksIn(".file-search__detail")).toEqual(["名局"]);
  });
});

describe("下の行の案内（AC-K35）", () => {
  const hint = () => document.querySelector(".file-search__keys span")?.textContent;

  test("固定でないキーを割り当てから作り、ファイルで足したキーが出る", () => {
    render(<FileSearchModal />);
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

  test("Esc の案内は、語があるかどうかで変わる", () => {
    render(<FileSearchModal />);
    expect(screen.getByText("Esc 閉じる")).toBeTruthy();
    type("藤井");
    expect(screen.getByText("Esc 語を削除")).toBeTruthy();
  });
});

const rows = () => screen.queryAllByRole("option");
const detail = () =>
  [...document.querySelectorAll(".file-search__detail dd")].map((dd) => dd.textContent);
const marksIn = (selector: string) =>
  [...rows()[0].querySelectorAll(`${selector} .file-search__mark`)].map((m) => m.textContent);

function treeOf(count: number): FileTreeNode {
  const names = Array.from({ length: count }, (_, i) => `局${String(i).padStart(3, "0")}.kif`);
  return { ...tree, children: names.map((name) => file(`/ws/${name}`, name)) };
}

describe("結果の一覧の操作", () => {
  test("1回のクリックで選び、ダブルクリックで開く。押しても入力欄のフォーカスを奪わない", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("プロ");
    const second = rows()[1];

    expect(fireEvent.mouseDown(second)).toBe(false);
    fireEvent.click(second, { detail: 1 });
    expect(second.getAttribute("aria-selected")).toBe("true");
    expect(selectNodeByAbsPath).not.toHaveBeenCalled();

    fireEvent.click(second, { detail: 2 });
    expect(selectNodeByAbsPath).toHaveBeenCalledTimes(1);
    expect(closeModal).toHaveBeenCalledWith({ skipReturn: true });
  });

  test("ダブルクリックの2回目が別の行に届いても、1回目に選んだ棋譜を開く", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("プロ");
    const [first, second] = rows();
    const name = second.querySelector(".file-search__title")!.textContent!;

    fireEvent.click(second, { detail: 1 });
    fireEvent.click(first, { detail: 2 });

    expect(selectNodeByAbsPath).toHaveBeenCalledTimes(1);
    const opened = selectNodeByAbsPath.mock.calls[0][0];
    expect(opened).toBe(name.includes("王位戦") ? "/ws/プロ/2024/b.kif" : "/ws/プロ/2024/a.kif");
  });

  test("盤に載っている棋譜は開き直させない", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("王位");
    key("Enter");

    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/ws/プロ/2024/b.kif", { forceReopen: false });
  });

  test("PageDown と PageUp は8行ずつ動き、端で止まる", async () => {
    treeState.current = treeOf(12);
    render(<FileSearchModal />);
    type("局");

    key("PageDown");
    expect(selectedText()).toBe("局008.kif");
    key("PageDown");
    expect(selectedText()).toBe("局011.kif");
    key("PageUp");
    expect(selectedText()).toBe("局003.kif");
    key("PageUp");
    expect(selectedText()).toBe("局000.kif");
  });

  test("選んだ行が見えるまでスクロールする", async () => {
    const seen: (string | null)[] = [];
    const proto = Element.prototype;
    const original = proto.scrollIntoView;
    proto.scrollIntoView = function (this: Element) {
      seen.push(this.textContent);
    };
    onTestFinished(() => {
      proto.scrollIntoView = original;
    });
    treeState.current = treeOf(3);
    render(<FileSearchModal />);
    type("局");
    key("ArrowDown");

    expect(seen[seen.length - 1]).toContain("局001.kif");
  });

  test("語を変えたら、先頭の行を選び直す", async () => {
    treeState.current = treeOf(3);
    render(<FileSearchModal />);
    type("局");
    key("ArrowDown");
    type("局0");

    expect(selectedText()).toBe("局000.kif");
  });

  test("100件を超えたら、出している件数と全部の件数を出す", () => {
    treeState.current = treeOf(101);
    render(<FileSearchModal />);
    type("局");

    expect(rows()).toHaveLength(100);
    expect(screen.getByText("上位 100件 / 全 101件")).toBeTruthy();
  });
});

describe("開けなかった棋譜の知らせ", () => {
  async function refuseFirst() {
    selectNodeByAbsPath.mockReturnValue(false);
    render(<FileSearchModal />);
    await finishLoading();
    type("プロ");
    doubleClick(rows()[1]);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(rows()[1].getAttribute("aria-selected")).toBe("true");
  }

  test("別の行を選んでいる間は出さない", async () => {
    await refuseFirst();
    key("ArrowDown");
    expect(screen.queryByRole("alert")).toBeNull();
    key("ArrowUp");
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  test("語を変えたら、同じ棋譜を選んでも出さない", async () => {
    await refuseFirst();
    type("プロ ");
    fireEvent.click(rows()[1]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("読み込みの状態の文", () => {
  test("ファイルツリーを読み込めていなければ、開き直すように言う", () => {
    treeState.current = null;
    render(<FileSearchModal />);
    expect(screen.getByText("ワークスペースの棋譜を読み込んでいません")).toBeTruthy();
    expect(screen.queryByText("全 0件")).toBeNull();
  });

  test("情報の読み込みが全部失敗したら、そう言って、名前だけで検索していることを添える", async () => {
    render(<FileSearchModal />);
    await act(async () => rejectHeaders(new Error("x")));
    type("羽生");

    expect(screen.getByRole("status").textContent).toMatch(/^棋譜の情報を取得できませんでした/);
    expect(screen.getByText("「羽生」に一致する棋譜はありません")).toBeTruthy();
  });

  test("一部の棋譜だけ読めなかったときも、当たらない理由に添える", async () => {
    render(<FileSearchModal />);
    await finishLoading();
    type("羽生");
    expect(screen.getByRole("status").textContent).toMatch(/ファイル名とフォルダだけで検索します/);
  });

  test("読み直している間は、前に読めなかった棋譜の数を出さない", async () => {
    const { rerender } = render(<FileSearchModal />);
    await finishLoading();
    expect(screen.getByText(/1局の情報を読み取れませんでした/)).toBeTruthy();
    urlParams.modal = undefined;
    rerender(<FileSearchModal />);
    urlParams.modal = "file-search";
    rerender(<FileSearchModal />);

    expect(screen.queryByText(/情報を読み取れませんでした/)).toBeNull();
  });
});

describe("行と詳細の内容", () => {
  async function renderWith(fields: [string, string][]) {
    treeState.current = tree;
    render(<FileSearchModal />);
    await act(async () => {
      resolveHeaders([{ status: "read", stamp: null, path: "/ws/プロ/2024/a.kif", fields }]);
    });
  }

  test("対局者が分からない棋譜は、ファイルの名前とフォルダに分けて、それぞれ当たった文字を強調する", () => {
    render(<FileSearchModal />);
    type("2024 永瀬");

    expect(rows()[0].querySelector(".file-search__title")?.textContent).toBe(
      "王座戦_藤井聡太_永瀬拓矢.kif",
    );
    expect(rows()[0].querySelector(".file-search__place")?.textContent).toBe("プロ/2024");
    expect(marksIn(".file-search__title")).toEqual(["永瀬"]);
    expect(marksIn(".file-search__place")).toEqual(["2024"]);
  });

  test("後手だけが分かる棋譜も、対局者を題にする", async () => {
    await renderWith([["後手", "羽生善治"]]);
    type("羽生");

    expect(rows()[0].querySelector(".file-search__title")?.textContent).toContain("羽生善治");
  });

  test("詳細に持ち時間とファイルの名前を出し、値がない項目は出さない", async () => {
    await renderWith([
      ["後手", "羽生善治"],
      ["持ち時間", "各5時間"],
    ]);
    type("羽生");

    expect(detail()).toEqual(["各5時間", "王座戦_藤井聡太_永瀬拓矢.kif"]);
  });

  test("対局者が分かる棋譜は、当たった文字がファイルの名前にある場合だけ、名前をフォルダに添える", async () => {
    await renderWith([["後手", "羽生善治"]]);
    const place = () => rows()[0].querySelector(".file-search__place")?.textContent;

    type("羽生");
    expect(place()).toBe("プロ/2024");
    type("王座戦");
    expect(place()).toBe("プロ/2024/王座戦_藤井聡太_永瀬拓矢.kif");
    expect(marksIn(".file-search__place")).toEqual(["王座戦"]);
  });

  test("ワークスペースの直下の棋譜は、そのことを表示する", () => {
    treeState.current = treeOf(1);
    render(<FileSearchModal />);
    type("局");
    expect(rows()[0].querySelector(".file-search__place")?.textContent).toBe(
      "ワークスペースの直下",
    );
    expect(rows()[0].querySelector(".file-search__detail")).toBeNull();
  });
});
