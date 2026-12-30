// @vitest-environment happy-dom
import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";
import { pendingWork } from "@/shared/lib/pendingWork";

const closeModal = vi.fn();
const params: { modal?: string; dir?: string; tab?: string; sfen?: string; returnTo?: string } = {
  modal: "create-file",
};

vi.mock("@/shared/lib/router/useURLParams", () => ({
  useURLParams: () => ({ params, closeModal }),
}));

const STUDY_SFEN = "4k4/9/9/9/9/9/9/9/4K4 w G 1";
const studyPositions = [{ id: "s1", sfen: STUDY_SFEN, label: "入玉", tags: [] }];

vi.mock("@/entities/study-positions/model/useStudyPositions", () => ({
  useStudyPositions: () => ({ state: { positions: studyPositions } }),
}));

const createNewFile = vi.fn();
const importKifuFile = vi.fn();
vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({
    createNewFile,
    importKifuFile,
    fileTree: {
      id: "/root",
      name: "root",
      path: "/root",
      isDirectory: true,
      children: [
        { id: "/root/研究", name: "研究", path: "/root/研究", isDirectory: true, children: [] },
      ],
    },
  }),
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

const selectNodeByAbsPath = vi.fn();
vi.mock("@/entities/file-tree/model/useFileTreeActions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/entities/file-tree/model/useFileTreeActions")>();
  const mocked = {
    ...actual,
    useFileTreeActions: (() => ({
      selectNodeByAbsPath,
    })) as unknown as typeof actual.useFileTreeActions,
  };
  return mocked satisfies typeof import("@/entities/file-tree/model/useFileTreeActions");
});

const { default: CreateFileModal } = await import("@/features/create-file/ui/CreateFileModal");

beforeEach(() => {
  params.modal = "create-file";
  params.tab = undefined;
  params.dir = undefined;
  params.sfen = undefined;
  params.returnTo = undefined;
  closeModal.mockReset();
  createNewFile.mockReset();
  createNewFile.mockResolvedValue({ success: true });
  importKifuFile.mockReset();
  importKifuFile.mockResolvedValue({ success: true });
  selectNodeByAbsPath.mockReset();
});
afterEach(cleanup);

const square = (x: number, y: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(
    `.pos-editor__square[data-x="${x}"][data-y="${y}"]`,
  );
  if (!el) throw new Error(`升が無い: (${x}, ${y})`);
  return el;
};

const hasPiece = (x: number, y: number): boolean => square(x, y).querySelector(".piece") !== null;

const tab = (name: string) => screen.getByRole("tab", { name, hidden: true });

const faceIn = (selector: string) => {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`タブが無い: ${selector}`);
  return within(el);
};
const importFace = () => faceIn(".kifu-import");
const boardFace = () => faceIn(".pos-editor");

function makeDirty() {
  fireEvent.click(square(7, 7));
  fireEvent.click(square(7, 6));
  expect(hasPiece(7, 6)).toBe(true);
  expect(hasPiece(7, 7)).toBe(false);
}

test("どちらのタブでも、下の行は「キャンセル」「作成して開く」の順", () => {
  render(<CreateFileModal />);

  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("棋譜を作成");
  const feet = [...document.querySelectorAll(".modal-foot__actions")].map((foot) =>
    [...foot.querySelectorAll("button")].map((b) => b.textContent),
  );
  expect(feet).toEqual([
    ["キャンセル", "作成して開く"],
    ["キャンセル", "作成して開く"],
  ]);
});

describe("タブの切り替え（X9）", () => {
  test("インポートへ移って戻っても、組んだものは残る", () => {
    render(<CreateFileModal />);
    makeDirty();

    fireEvent.click(tab("テキストから取り込む"));
    fireEvent.click(tab("新しく作成"));

    expect(hasPiece(7, 6)).toBe(true);
    expect(hasPiece(7, 7)).toBe(false);
  });

  test("インポートへ移ると掴んでいる駒は離れる", () => {
    render(<CreateFileModal />);
    fireEvent.click(square(7, 7));
    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);

    fireEvent.click(tab("テキストから取り込む"));
    fireEvent.click(tab("新しく作成"));

    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(false);
  });

  test("課題局面のパネルを出したままタブを往復しても、戻り先は盤", () => {
    render(<CreateFileModal />);
    fireEvent.change(boardFace().getByLabelText("ファイル名"), { target: { value: "45角戦法" } });
    fireEvent.click(screen.getByRole("button", { name: "課題局面から選択" }));
    expect(screen.getByRole("button", { name: "戻る" })).toBeTruthy();

    fireEvent.click(tab("テキストから取り込む"));
    fireEvent.click(tab("新しく作成"));

    expect(screen.queryByRole("button", { name: "戻る" })).toBeNull();
    expect(hasPiece(7, 7)).toBe(true);
    expect(boardFace().getByLabelText<HTMLInputElement>("ファイル名").value).toBe("45角戦法");
  });

  test("閉じて開き直すと、パネルは盤から始まる", () => {
    const { rerender } = render(<CreateFileModal />);
    fireEvent.click(tab("テキストから取り込む"));

    params.modal = undefined;
    rerender(<CreateFileModal />);
    params.modal = "create-file";
    rerender(<CreateFileModal />);

    expect(tab("新しく作成").getAttribute("aria-selected")).toBe("true");
  });
});

const KIF_TEXT = "手数----指手---------消費時間--\n   1 ７六歩(77)   ( 0:00/00:00:00)\n";

function fillImport() {
  fireEvent.click(tab("テキストから取り込む"));
  fireEvent.change(importFace().getByLabelText("棋譜のテキスト"), { target: { value: KIF_TEXT } });
  fireEvent.change(importFace().getByLabelText("ファイル名"), { target: { value: "研究" } });
}

const importForm = (): HTMLFormElement => {
  const form = document.querySelector<HTMLFormElement>(".kifu-import form");
  if (!form) throw new Error("インポートのフォームが無い");
  return form;
};

describe("インポートのタブから閉じる", () => {
  test("組みかけを持ったまま「キャンセル」を押すと確認が出る", () => {
    render(<CreateFileModal />);
    makeDirty();
    fireEvent.click(tab("テキストから取り込む"));

    fireEvent.click(importFace().getByRole("button", { name: "キャンセル" }));

    expect(screen.getByText("組んだ局面と、入力した内容がなくなります。")).toBeTruthy();
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("捨てるものが無ければ、そのまま閉じる", () => {
    render(<CreateFileModal />);
    fireEvent.click(tab("テキストから取り込む"));

    fireEvent.click(importFace().getByRole("button", { name: "キャンセル" }));

    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("棋譜を貼ったまま閉じようとすると確認が出る", () => {
    render(<CreateFileModal />);
    fireEvent.click(tab("テキストから取り込む"));
    fireEvent.change(importFace().getByLabelText("棋譜のテキスト"), {
      target: { value: KIF_TEXT },
    });

    fireEvent.click(importFace().getByRole("button", { name: "キャンセル" }));

    expect(screen.getByText("貼り付けたテキストと、入力した内容がなくなります。")).toBeTruthy();
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("貼った棋譜は、盤のパネルから Esc で閉じようとしても数える", () => {
    render(<CreateFileModal />);
    fireEvent.click(tab("テキストから取り込む"));
    fireEvent.change(importFace().getByLabelText("棋譜のテキスト"), {
      target: { value: KIF_TEXT },
    });
    fireEvent.click(tab("新しく作成"));

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.getByText("貼り付けたテキストと、入力した内容がなくなります。")).toBeTruthy();
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("両方あるときは両方を名指す", () => {
    render(<CreateFileModal />);
    makeDirty();
    fireEvent.click(tab("テキストから取り込む"));
    fireEvent.change(importFace().getByLabelText("棋譜のテキスト"), {
      target: { value: KIF_TEXT },
    });

    fireEvent.click(importFace().getByRole("button", { name: "キャンセル" }));

    expect(
      screen.getByText("組んだ局面と貼り付けたテキストと、入力した内容がなくなります。"),
    ).toBeTruthy();
  });

  test("「作成を続ける」なら、貼ったものは残る", () => {
    render(<CreateFileModal />);
    fireEvent.click(tab("テキストから取り込む"));
    fireEvent.change(importFace().getByLabelText("棋譜のテキスト"), {
      target: { value: KIF_TEXT },
    });
    fireEvent.click(importFace().getByRole("button", { name: "キャンセル" }));

    fireEvent.click(screen.getByRole("button", { name: "作成を続ける" }));

    expect(closeModal).not.toHaveBeenCalled();
    expect(importFace().getByLabelText<HTMLTextAreaElement>("棋譜のテキスト").value).toBe(KIF_TEXT);
  });

  test("インポートのタブへ移ると、貼り付け欄に焦点が入る", async () => {
    const frame = () =>
      act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

    render(<CreateFileModal />);
    await frame();
    expect(document.activeElement?.id).not.toBe("kifu-import-raw");

    fireEvent.click(tab("テキストから取り込む"));
    await frame();
    expect(document.activeElement?.id).toBe("kifu-import-raw");
  });
});

describe("作成中（W）", () => {
  test("作成が返るまでタブは押せない", async () => {
    let finish: (result: { success: boolean }) => void = () => undefined;
    createNewFile.mockReturnValue(
      new Promise<{ success: boolean }>((resolve) => {
        finish = resolve;
      }),
    );

    render(<CreateFileModal />);
    fireEvent.change(boardFace().getByLabelText("ファイル名"), { target: { value: "a" } });
    const form = document.querySelector(".pos-editor form");
    if (!form) throw new Error("フォームが無い");
    await act(async () => {
      fireEvent.submit(form);
    });

    expect((tab("テキストから取り込む") as HTMLButtonElement).disabled).toBe(true);
    expect(tab("テキストから取り込む").title).toBe("作成中は切り替えられません");
    expect(document.querySelector(".pos-editor__main")?.hasAttribute("inert")).toBe(true);

    await act(async () => {
      finish({ success: true });
    });
    expect((tab("テキストから取り込む") as HTMLButtonElement).disabled).toBe(false);
  });

  test("インポートの側で送信中も、タブが沈み Esc で閉じない", async () => {
    let finish: (result: { success: boolean }) => void = () => undefined;
    importKifuFile.mockReturnValue(
      new Promise<{ success: boolean }>((resolve) => {
        finish = resolve;
      }),
    );

    render(<CreateFileModal />);
    fillImport();
    await act(async () => {
      fireEvent.submit(importForm());
    });

    expect((tab("新しく作成") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.queryByText(/なくなります/)).toBeNull();

    await act(async () => {
      finish({ success: true });
    });
  });

  test("保存先はツリーのルートに倒れる（`dir=` が来ない入口がある）", async () => {
    render(<CreateFileModal />);
    fillImport();
    await act(async () => {
      fireEvent.submit(importForm());
    });

    expect(importKifuFile).toHaveBeenCalledTimes(1);
    expect(importKifuFile.mock.calls[0]?.[0]).toBe("/root");
  });
});

describe("ラベルと欄", () => {
  test.each([
    [".kifu-import", ["棋譜のテキスト", "ファイル名", "保存先"]],
    [".pos-editor", ["ファイル名", "保存先", "先手（任意）", "後手（任意）"]],
  ])("%s のラベルは、同じタブの中の欄を指す", (selector, labels) => {
    render(<CreateFileModal />);
    const face = document.querySelector<HTMLElement>(selector);
    if (!face) throw new Error(`タブが無い: ${selector}`);

    for (const text of labels) {
      const label = [...face.querySelectorAll("label")].find((el) => el.textContent === text);
      if (!label) throw new Error(`ラベルが無い: ${text}`);
      const control = document.getElementById(label.htmlFor);
      expect(control, text).not.toBeNull();
      expect(face.contains(control), text).toBe(true);
    }
  });
});

test("捨てるものを、ウィンドウを閉じる前の確認に届ける", () => {
  render(<CreateFileModal />);
  expect(pendingWork().unsavedInputs).toEqual([]);

  makeDirty();
  expect(pendingWork().unsavedInputs).toEqual(["組んだ局面"]);

  fillImport();
  expect(pendingWork().unsavedInputs).toEqual(["組んだ局面と貼り付けたテキスト"]);
});

describe("タブの並びのキー", () => {
  const frame = () =>
    act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  test("→ で「インポート」へ移り、次のフレームでもフォーカスはタブに残る。→ でもう一度押すと「作成」へ回る", async () => {
    render(<CreateFileModal />);
    await frame();
    tab("新しく作成").focus();

    const notPrevented = fireEvent.keyDown(tab("新しく作成"), { key: "ArrowRight" });
    await frame();

    expect(notPrevented).toBe(false);
    expect(tab("テキストから取り込む").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("テキストから取り込む"));

    fireEvent.keyDown(tab("テキストから取り込む"), { key: "ArrowRight" });
    expect(tab("新しく作成").getAttribute("aria-selected")).toBe("true");
  });

  test("矢印で出したインポートのタブを押し直しても、フォーカスはタブに残る", async () => {
    render(<CreateFileModal />);
    await frame();
    tab("新しく作成").focus();
    fireEvent.keyDown(tab("新しく作成"), { key: "ArrowRight" });
    await frame();

    fireEvent.click(tab("テキストから取り込む"));
    await frame();

    expect(document.activeElement).toBe(tab("テキストから取り込む"));
  });

  test("選んでいないタブは Tab の順から外れる", () => {
    render(<CreateFileModal />);

    expect(tab("新しく作成").getAttribute("tabindex")).toBe("0");
    expect(tab("テキストから取り込む").getAttribute("tabindex")).toBe("-1");
  });

  test("修飾キーを足した矢印ではタブを移さない", () => {
    render(<CreateFileModal />);

    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) {
      fireEvent.keyDown(tab("新しく作成"), { key: "ArrowRight", [modifier]: true });
      expect(tab("新しく作成").getAttribute("aria-selected")).toBe("true");
    }
  });
});

describe("作成に成功したら、作った棋譜を開いて閉じる", () => {
  test("盤で組む側", async () => {
    createNewFile.mockResolvedValue({ success: true, data: "/root/研究.kif" });
    render(<CreateFileModal />);
    fireEvent.change(boardFace().getByLabelText("ファイル名"), { target: { value: "研究" } });
    const form = document.querySelector(".pos-editor form");
    if (!form) throw new Error("フォームが無い");

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(selectNodeByAbsPath).toHaveBeenCalledTimes(1);
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/root/研究.kif", { forceReopen: true });
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("取り込む側", async () => {
    importKifuFile.mockResolvedValue({ success: true, data: "/root/研究.kif" });
    render(<CreateFileModal />);
    fillImport();

    await act(async () => {
      fireEvent.submit(importForm());
    });

    expect(selectNodeByAbsPath).toHaveBeenCalledTimes(1);
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/root/研究.kif", { forceReopen: true });
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("失敗したら何も開かず、モーダルも閉じない", async () => {
    importKifuFile.mockResolvedValue({
      success: false,
      error: {
        code: "already_exists",
        message: "destination already exists",
        path: "/root/研究.kif",
      },
    });
    render(<CreateFileModal />);
    fillImport();

    await act(async () => {
      fireEvent.submit(importForm());
    });

    expect(selectNodeByAbsPath).not.toHaveBeenCalled();
    expect(closeModal).not.toHaveBeenCalled();
  });
});

describe("URL の指定", () => {
  test("`tab=import` で開くと、インポートのタブだけを表示する", () => {
    params.tab = "import";
    render(<CreateFileModal />);

    expect(tab("テキストから取り込む").getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector<HTMLElement>(".kifu-import")?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>(".pos-editor")?.hidden).toBe(true);
  });

  test("`tab` の指定がない場合は、作成のタブだけを表示する", () => {
    render(<CreateFileModal />);

    expect(document.querySelector<HTMLElement>(".kifu-import")?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>(".pos-editor")?.hidden).toBe(false);
  });

  test("`dir` のフォルダを、両方のタブの保存先にする", () => {
    params.dir = "/root/研究";
    render(<CreateFileModal />);

    for (const face of [boardFace(), importFace()]) {
      expect(face.getByLabelText<HTMLInputElement>("保存先").value).toBe("/研究");
    }
  });
});

test("課題局面の一覧を表示している間に「作成」のタブを押すと、盤に戻る", () => {
  render(<CreateFileModal />);
  fireEvent.click(screen.getByRole("button", { name: "課題局面から選択" }));

  fireEvent.click(tab("新しく作成"));

  expect(screen.queryByRole("button", { name: "戻る" })).toBeNull();
  expect(document.querySelector<HTMLElement>(".pos-editor__main")?.hidden).toBe(false);
});

describe("課題局面から開く", () => {
  const openFromStudy = () => {
    params.sfen = STUDY_SFEN;
    params.returnTo = "study-positions";
    render(<CreateFileModal />);
  };
  const submitBoard = async () => {
    fireEvent.change(boardFace().getByLabelText("ファイル名"), { target: { value: "研究" } });
    await act(async () => {
      fireEvent.submit(document.querySelector(".pos-editor form")!);
    });
  };

  test("課題局面を盤に配置して、名前と手番を示す", () => {
    openFromStudy();

    expect(document.querySelectorAll(".pos-editor__square .piece")).toHaveLength(2);
    expect(document.querySelector("#pos-editor-handicap")?.textContent).toBe("課題局面: 入玉");
    expect(screen.getByRole("radio", { name: "後手番" }).getAttribute("aria-checked")).toBe("true");
  });

  test("編集していない場合は、確認しないで課題局面に戻る", () => {
    openFromStudy();
    fireEvent.click(screen.getByRole("button", { name: "課題局面に戻る" }));

    expect(closeModal).toHaveBeenCalledWith();
  });

  test("作成した場合は、課題局面に戻らないで、作業画面で棋譜を開く", async () => {
    createNewFile.mockResolvedValue({ success: true, data: "/root/研究.kif" });
    openFromStudy();
    await submitBoard();

    expect(createNewFile.mock.calls[0]?.[1].initialPosition.preset).toBe("OTHER");
    expect(selectNodeByAbsPath).toHaveBeenCalledWith("/root/研究.kif", { forceReopen: true });
    expect(closeModal).toHaveBeenCalledWith({ skipReturn: true });
  });

  test("作成した場所を、課題局面から作成する場合の保存先として保存する", async () => {
    appConfig.config = { root_dir: "/root", engine_root: null };
    createNewFile.mockResolvedValue({ success: true, data: "/root/研究.kif" });
    openFromStudy();
    await submitBoard();
    appConfig.config = null;

    expect(appConfig.setSaveDirConfig).toHaveBeenCalledWith(
      expect.objectContaining({ save_dir_study_position: expect.any(String) }),
    );
  });

  test("局面を読み取れない場合は、平手を配置する", () => {
    params.sfen = "これは SFEN ではない";
    render(<CreateFileModal />);

    expect(document.querySelectorAll(".pos-editor__square .piece")).toHaveLength(40);
    expect(document.querySelector("#pos-editor-handicap")?.textContent).toBe("平手");
  });
});
