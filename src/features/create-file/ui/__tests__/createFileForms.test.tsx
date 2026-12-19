// @vitest-environment happy-dom
import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

import type { FileTreeNode, FsError } from "@/entities/file-tree";
import * as parse from "@/entities/kifu/api/parse";

/**
 * インポートは、失敗を出す場所を自分で持つ。
 *
 * provider の `failToCaller` は衝突以外を積まない。フォームが `result.error` を
 * 捨てると失敗がどこにも出ず、押しても何も起きない画面になる。
 *
 * 組んだ局面から作る側は `features/position-editor` の `createForm.test.tsx`。
 */

const createNewFile = vi.fn();
const importKifuFile = vi.fn();

/** 保存先の一覧に要る欄だけを持つツリー */
const dir = (name: string, path: string, children: FileTreeNode[] = []): FileTreeNode =>
  ({
    name,
    path,
    isDirectory: true,
    children,
  }) as FileTreeNode;

/**
 * ツリーは操作のたびに丸ごと読み直される（`loadFileTree`）ので、差し替えられる形で持つ。
 * **ファイルを見張る仕組みは無い** —— 入れ替わる経路は、ツリーを触る操作と、
 * 開いたときの `dir=` が現在のツリーに無い場合。
 */
let fileTree: FileTreeNode = dir("root", "/root");

// 差し替えるのは実体の側。barrel は再 export なので、こちらを差し替えれば通る
vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile, importKifuFile, fileTree }),
}));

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

// 読める最小の kif。インポートの送信条件（棋譜として読めたこと）を満たすために要る
const KIF_TEXT = "手数----指手---------消費時間--\n   1 ７六歩(77)   ( 0:00/00:00:00)\n";

/**
 * 読めずに投げるテキスト
 *
 * **ただの文章では投げない。** KIF / KI2 / CSA のインポータは指し手を1つも
 * 読み取れなくても空の record を返すので、`{` で始めて JKF として読ませる。
 */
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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** 保存先の欄が見せている値 */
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

  /**
   * 貼られた棋譜を読んだ結果の3状態（仕様書の「インポートタブ」の表）。
   *
   * **未入力では何も出さない。** 貼る前に「貼ってください」と言う場所は、
   * 貼る欄の placeholder が既に持っている。
   */
  describe("貼った棋譜を読んだ結果", () => {
    test("未入力なら何も出さない", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      expect(screen.queryByText(/読めました/)).toBeNull();
      expect(screen.queryByText("棋譜として読めませんでした")).toBeNull();
    });

    /**
     * 「読めました」の1行では足りない。貼った人が確認したいのは
     * 「貼ろうとした棋譜がこれか」なので、素性（形式・手数・対局者・初期局面）を出す。
     */
    test("読めたら、読み取った棋譜の素性を出す", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("棋譜テキスト", KIF_TEXT);

      // 「形式」の欄（`kif`）と同じ綴りが出るので、素性の側から引く
      const summary = document.querySelector(".kifu-import__summary");
      expect(summary?.textContent).toContain("kif");
      expect(summary?.textContent).toContain("1手");
      // 欄が無いことは空文字でなく記号で表す（打ち忘れと区別が付かなくなる）
      expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    });

    test("読めなかったら、tier を付けて利用者向けの一文を見える位置に出す", () => {
      render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root" />);

      typeInto("棋譜テキスト", BROKEN_JKF);

      const notice = screen.getByText("棋譜として読めませんでした").closest(".notice");
      // tier は danger（同じテキストを貼り直しても直らない）。折りたたんだ中ではなく、
      // 見える位置に理由が出ていること
      expect(notice?.className).toContain("notice--danger");
      expect(notice?.textContent).toContain("読み込めませんでした");
      expect(document.querySelector("details")).toBeNull();
    });

    /**
     * 棋譜でない文章は**投げずに**「0手の棋譜」として返る
     * （`parseKifuStringToJKF` の doc）。投げなかったことを「読めた」と読むと、
     * 「読めました」と言い切ったうえで中身の無いファイルを作り、
     * 貼ったテキストごとモーダルを閉じる。
     */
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

    /**
     * 判定が返す `cause` は開発者向け（tsshogi の英文）。**画面はそれを出さない。**
     * 代わりに、この入口で何をすればよいかをここが足す。
     */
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
    // 失敗では記憶も最近使った場所も変えない（AC-F7）
    expect(appConfig.setSaveDirConfig).not.toHaveBeenCalled();
  });

  test("作成に成功したら、棋譜を作成の記憶と最近使った場所に保存先を書く（AC-F7）", async () => {
    importKifuFile.mockResolvedValue({ success: true, data: "/root/角換わり/研究.kif" });
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    appConfig.config = { root_dir: "/root", ai_root: null, save_dir_recent: ["研究"] };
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
    appConfig.config = { root_dir: "/root", ai_root: null, save_dir_create_file: "角換わり" };
    render(<KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="" />);

    expect(saveDirValue()).toBe("/角換わり");
  });

  // 拡張子を落とすのは送るときだけ（`kifuFileName`）。打鍵のたびに落とすと、
  // `.kif` の `f` を打った瞬間に4文字消える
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

  /**
   * 状態遷移表の (I, X14)。仕様 `save-folder.md` の「断り」と AC-F13。
   *
   * 黙ってルートへ戻すと、選んだ場所と違う所へ書く。値を残して断り、作成を押せなくする。
   */
  test("選んでいた保存先が消えたら、値を残して断り、作成を押せない", () => {
    fileTree = dir("root", "/root", [dir("角換わり", "/root/角換わり")]);
    const view = render(
      <KifuImportForm onCreated={onCreated} onCancel={onCancel} dirPath="/root/角換わり" />,
    );
    // 欄はルートを「/」、その下をルートからの相対で見せる
    expect(saveDirValue()).toBe("/角換わり");

    // ツリーを読み直したら、選んでいたフォルダだけが無くなっていた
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

  // 取り込みは書き込みとツリーの読み直しを通るので、返事までに間がある。
  // もう一度送ると、1回目は成功して2回目が already_exists になる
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
