// @vitest-environment happy-dom
import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

import type { FileTreeNode, FsError } from "@/entities/file-tree";
import * as parse from "@/entities/kifu/api/parse";

const createNewFile = vi.fn();
const importKifuFile = vi.fn();

const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({
    name,
    path,
    isDirectory: true,
    children,
  }) as FileTreeNode;

let fileTree: FileTreeNode | null = dir("root", "/root");
let isLoading = false;

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile, importKifuFile, fileTree, isLoading }),
}));

const appConfig = vi.hoisted(() => ({
  config: null as import("@/entities/app-config").AppConfig | null,
  setSaveDirConfig: vi.fn(async () => ({ success: true as const, data: undefined })),
}));
vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => appConfig) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});

const { default: KifuImportForm } = await import("@/features/create-file/ui/KifuImportForm");

const BAD_NAME: FsError = {
  code: "invalid_name_separator",
  message: "name contains a path separator",
  path: "/root",
};
const CONFLICT: FsError = {
  code: "already_exists",
  message: "destination already exists",
  path: "/root/a.kif",
};

const KIF_TEXT = "手数----指手---------消費時間--\n   1 ７六歩(77)   ( 0:00/00:00:00)\n";

const BROKEN_JKF = "{ これは JSON ではない";

const onCreated = vi.fn();
const onCancel = vi.fn();

beforeEach(() => {
  appConfig.config = null;
  appConfig.setSaveDirConfig.mockClear();
  createNewFile.mockReset();
  importKifuFile.mockReset();
  onCreated.mockReset();
  onCancel.mockReset();
  fileTree = dir("root", "/root");
  isLoading = false;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const saveDirValue = () => screen.getByLabelText<HTMLInputElement>("保存先").value;

function typeInto(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function submitForm() {
  const form = document.querySelector("form");
  if (!form) throw new Error("form is not rendered");
  await act(async () => {
    fireEvent.submit(form);
  });
}

describe("KifuImportForm", () => {
  function fillImport() {
    typeInto("棋譜テキスト", KIF_TEXT);
    typeInto("ファイル名", "研究");
  }

  describe("貼った棋譜を読んだ結果", () => {
    test("未入力なら何も出さない", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      expect(screen.queryByText(/読めました/)).toBeNull();
      expect(screen.queryByText("棋譜として読めませんでした")).toBeNull();
    });

    test("読めたら、読み取った棋譜の素性を出す", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("棋譜テキスト", KIF_TEXT);

      const summary = document.querySelector(".kifu-import__summary");
      expect(summary?.textContent).toContain("kif");
      expect(summary?.textContent).toContain("1手");
      expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    });

    test("読めなかったら、tier を付けて利用者向けの一文を見える位置に出す", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("棋譜テキスト", BROKEN_JKF);

      const notice = screen.getByText("棋譜として読めませんでした").closest(".notice");
      expect(notice?.className).toContain("notice--danger");
      expect(notice?.textContent).toContain("読み込めませんでした");
      expect(document.querySelector("details")).toBeNull();
    });

    test("棋譜でない文章は、読めなかったことにする", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("棋譜テキスト", "これは棋譜ではないただの文章です");

      expect(screen.getByText("棋譜として読めませんでした")).toBeTruthy();
      expect(screen.queryByText(/読めました/)).toBeNull();
    });

    test("指し手を1つも読み取れないものでは、作成を押せない", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("ファイル名", "研究");
      typeInto("棋譜テキスト", "これは棋譜ではないただの文章です");

      expect(screen.getByRole<HTMLButtonElement>("button", { name: /作成/ }).disabled).toBe(true);
    });

    test("開発者向けの手掛かりは画面に出さず、このタブの直し方を足す", () => {
      vi.spyOn(parse, "readKifuText").mockReturnValue({
        readable: false,
        message: "棋譜形式の判定に失敗しました。",
        cause: "RangeError: Maximum call stack size exceeded",
      });
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("棋譜テキスト", KIF_TEXT);

      const notice = screen.getByText("棋譜として読めませんでした").closest(".notice");
      expect(notice?.textContent).toContain("棋譜形式の判定に失敗しました。");
      expect(notice?.textContent).not.toContain("Maximum call stack");
      expect(notice?.textContent).toContain("貼り付けてください");
    });

    test("読めないうちは作成を押せない", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("ファイル名", "研究");
      typeInto("棋譜テキスト", BROKEN_JKF);

      expect(screen.getByRole<HTMLButtonElement>("button", { name: /作成/ }).disabled).toBe(true);
    });
  });

  test("インポートに失敗したら理由が出る", async () => {
    importKifuFile.mockResolvedValue({ success: false, error: BAD_NAME });
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

    fillImport();
    await submitForm();

    expect(importKifuFile).toHaveBeenCalledTimes(1);
    expect(screen.getByText("名前に / や \\ は使えません")).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
    expect(appConfig.setSaveDirConfig).not.toHaveBeenCalled();
  });

  test("作成に成功したら、棋譜を作成の記憶と最近使った場所に保存先を書く（AC-F7）", async () => {
    importKifuFile.mockResolvedValue({ success: true, data: "/root/角換わり/研究.kif" });
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    appConfig.config = { root_dir: "/root", engine_root: null, save_dir_recent: ["研究"] };
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root/角換わり" />);

    fillImport();
    await submitForm();

    expect(appConfig.setSaveDirConfig).toHaveBeenCalledWith({
      save_dir_create_file: "角換わり",
      save_dir_recent: ["角換わり", "研究"],
    });
  });

  test("ようこそ画面から開いたら、前回棋譜を作成で作った場所が入る（AC-F3）", () => {
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    appConfig.config = { root_dir: "/root", engine_root: null, save_dir_create_file: "角換わり" };
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="" />);

    expect(saveDirValue()).toBe("/角換わり");
  });

  test("拡張子まで打っても、打った文字は欄から消えない", () => {
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

    typeInto("ファイル名", "45角戦法.kif");

    expect(screen.getByLabelText<HTMLInputElement>("ファイル名").value).toBe("45角戦法.kif");
  });

  test("打った拡張子は二重に付かない", async () => {
    importKifuFile.mockResolvedValue({ success: true, data: "/root/45角戦法.kif" });
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

    typeInto("棋譜テキスト", KIF_TEXT);
    typeInto("ファイル名", "45角戦法.kif");
    await submitForm();

    expect(importKifuFile).toHaveBeenCalledWith("/root", "45角戦法.kif", expect.any(String));
  });

  test("選んでいた保存先が消えたら、値を残して断り、作成を押せない", () => {
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    const view = render(
      <KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root/角換わり" />,
    );
    expect(saveDirValue()).toBe("/角換わり");

    fileTree = dir("root", "/root");
    view.rerender(
      <KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root/角換わり" />,
    );

    expect(saveDirValue()).toBe("/角換わり");
    expect(screen.getByRole("alert").textContent).toBe(
      "このフォルダはありません。ほかのフォルダを選択してください",
    );
    fillImport();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "作成" }).disabled).toBe(true);
  });

  test("ツリーから開いたら、そのフォルダが保存先になる", () => {
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root/角換わり" />);

    expect(saveDirValue()).toBe("/角換わり");
  });

  test("ようこそ画面から開いたら（`dir=` が来ない）、保存先はツリーのルート", () => {
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="" />);

    expect(saveDirValue()).toBe("/");
  });

  test("ツリーのルートが替わったら、保存先を新しいルートへ戻す", async () => {
    importKifuFile.mockResolvedValue({ success: true, data: "/other/研究.kif" });
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    const view = render(
      <KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root/角換わり" />,
    );

    fileTree = dir("other", "/other", [dir("角換わり", "/other/角換わり")]);
    view.rerender(
      <KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root/角換わり" />,
    );

    fillImport();
    await submitForm();
    expect(importKifuFile).toHaveBeenCalledWith("/other", "研究.kif", expect.any(String));
  });

  test("返事を待つあいだにもう一度送っても、2本は取り込まない", async () => {
    let resolve: (value: unknown) => void = () => {};
    importKifuFile.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

    fillImport();
    await submitForm();
    await submitForm();

    expect(importKifuFile).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ success: true, data: "/root/研究.kif" }));
  });

  test("衝突は別名を選ぶ対話が引き取るので、フォーム側では出さない", async () => {
    importKifuFile.mockResolvedValue({ success: false, error: CONFLICT });
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

    fillImport();
    await submitForm();

    expect(importKifuFile).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("同じ名前のものが既にあります")).toBeNull();
  });
});

describe("棋譜を取り込むフォームの送信", () => {
  const renderForm = () =>
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

  test("ファイル名が空の場合と、棋譜を読み取れない場合は、フォームを送信しても取り込まない", async () => {
    renderForm();
    typeInto("棋譜テキスト", KIF_TEXT);
    await submitForm();

    typeInto("ファイル名", "研究");
    typeInto("棋譜テキスト", BROKEN_JKF);
    await submitForm();

    expect(importKifuFile).not.toHaveBeenCalled();
  });

  test("ブラウザの既定の送信を取り消す", async () => {
    renderForm();
    const form = document.querySelector("form")!;
    let notPrevented = true;
    await act(async () => {
      notPrevented = fireEvent.submit(form);
    });

    expect(notPrevented).toBe(false);
  });

  test("テキストの前後の空白を除いて取り込む", async () => {
    importKifuFile.mockResolvedValue({ success: true, data: "/root/研究.kif" });
    renderForm();
    typeInto("棋譜テキスト", `\n\n${KIF_TEXT}\n`);
    typeInto("ファイル名", "研究");
    await submitForm();

    expect(importKifuFile).toHaveBeenCalledWith("/root", "研究.kif", KIF_TEXT.trim());
  });

  test("もう一度送信すると、結果を待つ間に前の失敗の理由を消し、保存先を変更できなくする", async () => {
    importKifuFile.mockResolvedValueOnce({ success: false, error: BAD_NAME });
    renderForm();
    typeInto("棋譜テキスト", KIF_TEXT);
    typeInto("ファイル名", "研究");
    await submitForm();
    expect(screen.getByText("名前に / や \\ は使えません")).toBeTruthy();

    let resolve: (value: unknown) => void = () => {};
    importKifuFile.mockReturnValue(new Promise((r) => (resolve = r)));
    await submitForm();

    expect(screen.queryByText("名前に / や \\ は使えません")).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("保存先").disabled).toBe(true);
    await act(async () => resolve({ success: true, data: "/root/研究.kif" }));
    expect(screen.getByLabelText<HTMLInputElement>("保存先").disabled).toBe(false);
  });
});

describe("棋譜のテキスト", () => {
  test("空白だけの場合は、未入力として扱う", () => {
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);
    typeInto("棋譜テキスト", " \n ");

    expect(screen.queryByText("棋譜として読めませんでした")).toBeNull();
  });

  test("読み取れなかった原因を、コンソールに出力する", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(parse, "readKifuText").mockReturnValue({
      readable: false,
      message: "棋譜形式の判定に失敗しました。",
      cause: "RangeError",
    });
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);
    typeInto("棋譜テキスト", KIF_TEXT);

    expect(logged).toHaveBeenCalledWith(expect.any(String), "RangeError");
  });
});

describe("保存先の欄", () => {
  test("最近使った場所を一覧に表示して、フォルダを選択するボタンを出す", () => {
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    appConfig.config = { root_dir: "/root", engine_root: null, save_dir_recent: ["角換わり"] };
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

    fireEvent.click(screen.getByLabelText("保存先"));

    expect(screen.getByText("最近使った場所")).toBeTruthy();
    expect(screen.getByRole("button", { name: "選択…" })).toBeTruthy();
  });

  test("フォルダを読み込んでいる間は、欄を無効にしない", () => {
    fileTree = null;
    isLoading = true;
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

    expect(screen.getByLabelText<HTMLInputElement>("保存先").disabled).toBe(false);
  });
});
