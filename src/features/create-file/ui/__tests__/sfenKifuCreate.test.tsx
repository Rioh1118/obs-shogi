// @vitest-environment happy-dom
import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

import type { FileTreeNode, FsError } from "@/entities/file-tree";

/**
 * 課題局面から棋譜を作る対話（仕様書の「課題局面から作成」）。
 *
 * `AppModalLayer` が常にマウントしているので、開くたびにフォームが初期化されることと、
 * 失敗を出す場所をこの対話が持つことを見る。
 */

const closeModal = vi.fn();
const params: { modal?: string; sfen?: string } = {};

vi.mock(
  "@/shared/lib/router/useURLParams",
  () =>
    ({
      useURLParams: () =>
        ({ params, closeModal }) as unknown as ReturnType<
          typeof import("@/shared/lib/router/useURLParams").useURLParams
        >,
    }) satisfies typeof import("@/shared/lib/router/useURLParams"),
);

const createNewFile = vi.fn();

const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({
    name,
    path,
    isDirectory: true,
    children,
  }) as FileTreeNode;

let fileTree: FileTreeNode | null = dir("root", "/root");

vi.mock("@/entities/file-tree/model/useFileTree", () => {
  const mocked = {
    useFileTree: () =>
      ({ createNewFile, fileTree }) as unknown as ReturnType<
        typeof import("@/entities/file-tree/model/useFileTree").useFileTree
      >,
  };
  return mocked satisfies typeof import("@/entities/file-tree/model/useFileTree");
});

/** 保存先の欄は前回作った場所と最近使った場所を設定から読み、作成に成功したら書く */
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

const { default: SfenKifuCreateModal } =
  await import("@/features/create-file/ui/SfenKifuCreateModal");

const SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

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

beforeEach(() => {
  params.modal = "sfen-kifu-create";
  params.sfen = SFEN;
  closeModal.mockReset();
  createNewFile.mockReset();
  fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
});

afterEach(cleanup);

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

/** 保存先の欄（打てる欄と一覧）を開き、場所が `label` の行を押す */
function chooseDir(label: string) {
  fireEvent.click(screen.getByLabelText("保存先"));
  const row = screen
    .getAllByRole("option")
    .find((option) => option.firstElementChild?.textContent === label);
  if (!row) throw new Error(`行が無い: ${label}`);
  fireEvent.click(row);
}

const createButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /作成/ });

describe("SfenKifuCreateModal", () => {
  test("開いていなければ何も描かない", () => {
    params.modal = undefined;
    render(<SfenKifuCreateModal />);

    expect(document.querySelector(".sfen-kifu-create")).toBeNull();
  });

  test("局面が無ければ何も描かない", () => {
    params.sfen = undefined;
    render(<SfenKifuCreateModal />);

    expect(document.querySelector(".sfen-kifu-create")).toBeNull();
  });

  test("題を出し、名前を打つまで作成を押せない", () => {
    render(<SfenKifuCreateModal />);

    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("課題局面から棋譜を作成");
    expect(createButton().disabled).toBe(true);
    typeInto("ファイル名", "研究");
    expect(createButton().disabled).toBe(false);
  });

  test("キャンセルで閉じる", () => {
    render(<SfenKifuCreateModal />);
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("局面を OTHER として、選んだ保存先へ作り、作れたら閉じる", async () => {
    createNewFile.mockResolvedValue({ success: true, data: "/root/角換わり/研究.kif" });
    render(<SfenKifuCreateModal />);

    expect(screen.getByLabelText<HTMLInputElement>("保存先").value).toBe("/");
    chooseDir("/角換わり");
    typeInto("ファイル名", "研究.kif");
    typeInto("先手名", " 先手 ");
    await submitForm();

    expect(createNewFile).toHaveBeenCalledTimes(1);
    const [parent, options] = createNewFile.mock.calls[0];
    expect(parent).toBe("/root/角換わり");
    expect(options.fileName).toBe("研究.kif");
    expect(options.format).toBe("kif");
    expect(options.gameInfo).toEqual({ black: "先手", white: undefined });
    expect(options.initialPosition.preset).toBe("OTHER");
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("作成に失敗したら理由を出し、保存先を選び直すと消す", async () => {
    createNewFile.mockResolvedValue({ success: false, error: BAD_NAME });
    render(<SfenKifuCreateModal />);

    typeInto("ファイル名", "研究");
    await submitForm();

    expect(screen.getByText("名前に / や \\ は使えません")).toBeTruthy();
    expect(closeModal).not.toHaveBeenCalled();

    chooseDir("/角換わり");
    expect(screen.queryByText("名前に / や \\ は使えません")).toBeNull();
  });

  test("衝突は別名を選ぶ対話が引き取るので、ここでは出さない", async () => {
    createNewFile.mockResolvedValue({ success: false, error: CONFLICT });
    render(<SfenKifuCreateModal />);

    typeInto("ファイル名", "研究");
    await submitForm();

    expect(screen.queryByText("同じ名前のものが既にあります")).toBeNull();
  });

  test("返事を待つあいだにもう一度押しても、2本は作らない", async () => {
    let resolve: (value: unknown) => void = () => {};
    createNewFile.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<SfenKifuCreateModal />);

    typeInto("ファイル名", "研究");
    await submitForm();
    await submitForm();

    expect(createNewFile).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ success: true, data: "/root/研究.kif" }));
  });

  test("ツリーが無ければ、理由を出して作成を押せない", () => {
    fileTree = null;
    render(<SfenKifuCreateModal />);

    typeInto("ファイル名", "研究");

    expect(screen.getByText("保存先がありません。先にワークスペースを開いてください")).toBeTruthy();
    expect(createButton().disabled).toBe(true);
  });

  test("閉じて開き直すと、打った名前も選んだ保存先も消える", () => {
    const view = render(<SfenKifuCreateModal />);
    typeInto("ファイル名", "研究");
    typeInto("先手名", "先手");
    chooseDir("/角換わり");

    params.modal = undefined;
    view.rerender(<SfenKifuCreateModal />);
    params.modal = "sfen-kifu-create";
    view.rerender(<SfenKifuCreateModal />);

    expect(screen.getByLabelText<HTMLInputElement>("ファイル名").value).toBe("");
    expect(screen.getByLabelText<HTMLInputElement>("先手名").value).toBe("");
    expect(screen.getByLabelText<HTMLInputElement>("保存先").value).toBe("/");
  });

  test("開いているあいだにツリーのルートが替わったら、保存先を新しいルートへ戻す", () => {
    const view = render(<SfenKifuCreateModal />);
    chooseDir("/角換わり");
    typeInto("ファイル名", "研究");

    fileTree = dir("other", "/other");
    view.rerender(<SfenKifuCreateModal />);

    expect(screen.getByLabelText<HTMLInputElement>("保存先").value).toBe("/");
    // ルートが替わっても、打った名前は残る
    expect(screen.getByLabelText<HTMLInputElement>("ファイル名").value).toBe("研究");
  });

  /** 仕様 `save-folder.md` の「断り」と AC-F13。黙ってルートへ戻すと、選んだ場所と違う所へ書く */
  test("選んでいた保存先が消えたら、値を残して断り、作成しない", async () => {
    const view = render(<SfenKifuCreateModal />);
    chooseDir("/角換わり");

    fileTree = dir("root", "/root");
    view.rerender(<SfenKifuCreateModal />);
    typeInto("ファイル名", "研究");
    await submitForm();

    expect(screen.getByLabelText<HTMLInputElement>("保存先").value).toBe("/角換わり");
    expect(
      screen.getByText("このフォルダはありません。ほかのフォルダを選択してください"),
    ).toBeTruthy();
    expect(createNewFile).not.toHaveBeenCalled();
  });
});
