// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Profiler, startTransition, useState } from "react";
import type { StudyPosition } from "@/entities/study-positions/model/types";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const NEXT_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 1";

const closeModal = vi.fn();
const notify = vi.fn();
const params: { modal?: string } = {};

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

vi.mock(
  "@/shared/lib/notification/useNotifications",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/shared/lib/notification/useNotifications")>()),
      useNotify: () => ({ notify, dismiss: vi.fn(), dismissByKey: vi.fn() }),
    }) satisfies typeof import("@/shared/lib/notification/useNotifications"),
);

let loadedAbsPath: string | null = "/root/対局.kif";
let currentSfen: string | null = SFEN;
let currentTesuu = 12;
let inTrial = false;
vi.mock("@/entities/game", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/game")>();
  return {
    ...actual,
    useGame: () =>
      ({
        state: { loadedAbsPath },
        view: { currentSfen, currentTesuu, trial: inTrial ? { rows: [], selected: 0 } : null },
      }) as unknown as ReturnType<typeof import("@/entities/game").useGame>,
  } satisfies typeof import("@/entities/game");
});

const addPosition = vi.fn();
const updatePosition = vi.fn();
const deletePosition = vi.fn();
let saved: StudyPosition | null = null;
const findBySfen = (sfen: string | null) => (sfen === SFEN ? saved : null);

vi.mock("@/entities/study-positions/model/useStudyPositions", () => {
  const mocked = {
    useStudyPositions: () =>
      ({
        addPosition,
        updatePosition,
        deletePosition,
        findBySfen,
      }) as unknown as ReturnType<
        typeof import("@/entities/study-positions/model/useStudyPositions").useStudyPositions
      >,
  };
  return mocked satisfies typeof import("@/entities/study-positions/model/useStudyPositions");
});

const { default: StudyPositionSavePanel } =
  await import("@/features/study-position-save/ui/StudyPositionSavePanel");

const tagsInput = () => document.querySelector<HTMLInputElement>("#study-position-tags")!;
const { useKeybindingReceiver } = await import("@/entities/keybinding");

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

const SAVED: StudyPosition = {
  id: "p1",
  sfen: SFEN,
  label: "角換わりの急所",
  description: "先手良し",
  state: "active",
  tags: ["角換わり"],
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  params.modal = "study-position-save";
  loadedAbsPath = "/root/対局.kif";
  currentSfen = SFEN;
  currentTesuu = 12;
  inTrial = false;
  saved = null;
  closeModal.mockReset();
  notify.mockReset();
  addPosition.mockReset();
  updatePosition.mockReset();
  deletePosition.mockReset();
});
afterEach(cleanup);

const titleInput = () => screen.getByLabelText<HTMLInputElement>("タイトル");

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

const pressConfirm = () =>
  act(async () => {
    const dialog = screen.getByRole("dialog", { name: /削除しますか/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "削除" }));
  });

describe("StudyPositionSavePanel", () => {
  test("開いていなければ何も描かない", () => {
    params.modal = undefined;
    render(<StudyPositionSavePanel />);

    expect(document.querySelector(".sp-save")).toBeNull();
  });

  test("盤の局面を保存するときは、手数とファイル名を添える", () => {
    render(<StudyPositionSavePanel />);

    expect(screen.getByText("対局.kif の 12手目")).toBeTruthy();
  });

  test("検討盤の局面を保存するときは、手数とファイル名を出さない（trial-board.md の AC-T3）", () => {
    inTrial = true;
    render(<StudyPositionSavePanel />);

    expect(document.querySelector(".sp-save__context")).toBeNull();
  });

  test("保存の説明に、保存の操作のキーを出す（AC-K35）", () => {
    render(<StudyPositionSavePanel />);

    expect(screen.getByRole("button", { name: "保存" }).title).toBe("保存（Ctrl+Enter）");
  });

  test("保存する局面が無ければ、保存を押せない", () => {
    currentSfen = null;
    render(<StudyPositionSavePanel />);

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled).toBe(true);
  });

  test("保存している間は、もう一度押せない", async () => {
    addPosition.mockReturnValue(new Promise(() => {}));
    render(<StudyPositionSavePanel />);
    await press("保存");

    const button = screen.getByRole<HTMLButtonElement>("button", { name: "保存しています" });
    expect(button.disabled).toBe(true);
  });

  test("研究状態は、選んだものだけを塗る", () => {
    render(<StudyPositionSavePanel />);
    fireEvent.click(screen.getByRole("radio", { name: "資料" }));

    const items = screen.getAllByRole("radio");
    expect(
      items
        .filter((item) => item.className.includes("sp-state-seg__item--active"))
        .map((item) => item.textContent),
    ).toEqual(["資料"]);
  });

  test("保存していない局面では、削除のボタンも、上書きの案内も出さない", () => {
    render(<StudyPositionSavePanel />);

    expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
    expect(screen.queryByText(/保存済みです/)).toBeNull();
  });

  test("保存していない局面は、打った値で足して閉じる", async () => {
    addPosition.mockResolvedValue(SAVED);
    render(<StudyPositionSavePanel />);

    fireEvent.change(titleInput(), { target: { value: "急所" } });
    fireEvent.click(screen.getByRole("radio", { name: "研究中" }));
    await press("保存");

    expect(addPosition).toHaveBeenCalledWith({
      sfen: SFEN,
      label: "急所",
      state: "active",
      tags: [],
      description: "",
    });
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("保存済みの局面は、記録の値で開いて上書きする", async () => {
    saved = SAVED;
    updatePosition.mockResolvedValue(SAVED);
    render(<StudyPositionSavePanel />);

    expect(screen.getByText("この局面は保存済みです。保存すると上書きします。")).toBeTruthy();
    expect(titleInput().value).toBe("角換わりの急所");
    fireEvent.change(titleInput(), { target: { value: "急所" } });
    await press("保存");

    expect(updatePosition).toHaveBeenCalledWith({
      id: "p1",
      label: "急所",
      state: "active",
      tags: ["角換わり"],
      description: "先手良し",
    });
  });

  test("タグの欄に打ったまま Enter を押さずに保存すると、打った文字をタグに足す（AC-M30）", async () => {
    saved = SAVED;
    updatePosition.mockResolvedValue(SAVED);
    render(<StudyPositionSavePanel />);

    fireEvent.change(tagsInput(), { target: { value: " 終盤 " } });
    await press("保存");

    expect(updatePosition).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ["角換わり", "終盤"] }),
    );
  });

  test("タグの欄にカンマで区切った文字を貼り付けると、全部をタグにする（AC-M29）", async () => {
    addPosition.mockResolvedValue(SAVED);
    render(<StudyPositionSavePanel />);

    fireEvent.change(tagsInput(), { target: { value: "研究,角換わり" } });
    await press("保存");

    expect(addPosition).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ["研究", "角換わり"] }),
    );
  });

  test("保存が終わる前に閉じたら、終わっても、後から開いた画面を閉じない", async () => {
    let finish = (_: StudyPosition) => {};
    addPosition.mockReturnValue(new Promise<StudyPosition>((resolve) => (finish = resolve)));
    const view = render(<StudyPositionSavePanel />);
    await press("保存");
    view.unmount();

    await act(async () => finish(SAVED));
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("開くと、タイトルの欄にフォーカスを移す", () => {
    render(<StudyPositionSavePanel />);

    expect(document.activeElement).toBe(titleInput());
  });

  test("保存と削除に成功したら、消える通知で知らせる", async () => {
    const passing = { presentation: "toast", autoDismiss: true };
    addPosition.mockResolvedValue(SAVED);
    const view = render(<StudyPositionSavePanel />);
    await press("保存");
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ ...passing, title: "課題局面を保存しました" }),
    );
    view.unmount();

    saved = SAVED;
    deletePosition.mockResolvedValue(undefined);
    render(<StudyPositionSavePanel />);
    await press("削除");
    await pressConfirm();
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ ...passing, title: "課題局面を削除しました" }),
    );
  });

  test("Escape で閉じる。保存している間は閉じない", async () => {
    addPosition.mockReturnValue(new Promise(() => {}));
    render(<StudyPositionSavePanel />);
    fireEvent.keyDown(titleInput(), { key: "Escape" });
    expect(closeModal).toHaveBeenCalledTimes(1);

    await press("保存");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("保存に失敗しても、打ちかけだった文字はタグのまま残る", async () => {
    addPosition.mockRejectedValue(new Error("書き込めませんでした"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<StudyPositionSavePanel />);

    fireEvent.change(tagsInput(), { target: { value: "終盤" } });
    await press("保存");

    expect(screen.getByRole("button", { name: "終盤を削除" })).toBeTruthy();
    expect(tagsInput().value).toBe("");
  });

  test("保存に失敗したら理由を出し、打った値を残して閉じない", async () => {
    addPosition.mockRejectedValue(new Error("書き込めませんでした"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<StudyPositionSavePanel />);

    fireEvent.change(titleInput(), { target: { value: "急所" } });
    await press("保存");

    expect(screen.getByRole("alert").textContent).toBe(
      "保存できませんでした。入力した内容は残っています。\n書き込めませんでした",
    );
    expect(titleInput().value).toBe("急所");
    expect(closeModal).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  test.each([
    ["macOS", "Macintosh; Intel Mac OS X 10_15_7", { metaKey: true }, { ctrlKey: true }],
    ["Windows", "Windows NT 10.0; Win64; x64", { ctrlKey: true }, { metaKey: true }],
  ])("%s は ⌘+Enter（ほかは Ctrl+Enter）でも保存する", async (_, agent, mod, other) => {
    const userAgent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    onTestFinished(() => userAgent.mockRestore());
    addPosition.mockResolvedValue(SAVED);
    render(<KeybindingReceiver />);
    render(<StudyPositionSavePanel />);

    await act(async () => {
      fireEvent.keyDown(titleInput(), { key: "Enter", code: "Enter", ...other });
    });
    expect(addPosition).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.keyDown(titleInput(), { key: "Enter", code: "Enter", ...mod });
    });
    expect(addPosition).toHaveBeenCalledTimes(1);
  });

  test("削除は確認を通してから消す", async () => {
    saved = SAVED;
    deletePosition.mockResolvedValue(undefined);
    render(<StudyPositionSavePanel />);

    await press("削除");
    expect(deletePosition).not.toHaveBeenCalled();
    await pressConfirm();

    expect(deletePosition).toHaveBeenCalledWith("p1");
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("開いた後に記録が届いたら、空のフォームを記録の値で詰め直す", () => {
    const view = render(<StudyPositionSavePanel />);
    expect(screen.getByRole("heading").textContent).toBe("局面を保存");

    saved = SAVED;
    view.rerender(<StudyPositionSavePanel />);

    expect(screen.getByRole("heading").textContent).toBe("課題局面を編集");
    expect(titleInput().value).toBe("角換わりの急所");
  });

  test("打った後に記録が届いても、打った値を残す", () => {
    const view = render(<StudyPositionSavePanel />);
    fireEvent.change(titleInput(), { target: { value: "急所" } });

    saved = SAVED;
    view.rerender(<StudyPositionSavePanel />);

    expect(titleInput().value).toBe("急所");
    expect(screen.getByRole("heading").textContent).toBe("局面を保存");
  });

  test("タグの欄に打っただけでも、後から届いた記録で打った文字を消さない", () => {
    const view = render(<StudyPositionSavePanel />);
    fireEvent.change(tagsInput(), { target: { value: "終盤" } });

    saved = SAVED;
    view.rerender(<StudyPositionSavePanel />);

    expect(tagsInput().value).toBe("終盤");
  });

  test("足している間に一覧が先に差し替わっても、題を変えない", async () => {
    let resolve: (p: StudyPosition) => void = () => undefined;
    addPosition.mockReturnValue(new Promise<StudyPosition>((r) => (resolve = r)));
    const view = render(<StudyPositionSavePanel />);
    await press("保存");

    saved = SAVED;
    view.rerender(<StudyPositionSavePanel />);
    expect(screen.getByRole("heading").textContent).toBe("局面を保存");

    await act(async () => resolve(SAVED));
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("消している間に一覧が先に差し替わっても、題を変えない", async () => {
    saved = SAVED;
    deletePosition.mockReturnValue(new Promise<void>(() => undefined));
    const view = render(<StudyPositionSavePanel />);
    await press("削除");
    await pressConfirm();

    saved = null;
    view.rerender(<StudyPositionSavePanel />);
    expect(screen.getByRole("heading", { name: "課題局面を編集" })).toBeTruthy();
  });

  test("足すのに失敗して一覧が戻っても、打った値を残す", async () => {
    let reject: (e: Error) => void = () => undefined;
    addPosition.mockReturnValue(new Promise<StudyPosition>((_, r) => (reject = r)));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(<StudyPositionSavePanel />);
    fireEvent.change(titleInput(), { target: { value: "急所" } });
    await press("保存");

    saved = { ...SAVED, label: "急所" };
    view.rerender(<StudyPositionSavePanel />);
    saved = null;
    await act(async () => reject(new Error("書き込めませんでした")));

    expect(screen.getByText(/書き込めませんでした$/)).toBeTruthy();
    expect(titleInput().value).toBe("急所");
  });

  test("読み直して保存済みと分かっても、打った値と理由を残す", async () => {
    addPosition.mockImplementation(() => {
      saved = SAVED;
      return Promise.reject(new Error("この局面はもう保存されています。開き直すと編集できます"));
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(<StudyPositionSavePanel />);
    fireEvent.change(titleInput(), { target: { value: "急所" } });
    await press("保存");
    view.rerender(<StudyPositionSavePanel />);

    expect(screen.getByText(/もう保存されています/)).toBeTruthy();
    expect(titleInput().value).toBe("急所");
  });

  test("開いている間に、一覧の同じ局面の記録が別の記録に入れ替わったら、その記録で詰め直す", () => {
    saved = SAVED;
    const view = render(<StudyPositionSavePanel />);
    fireEvent.change(titleInput(), { target: { value: "急所" } });

    saved = { ...SAVED, id: "p2", label: "矢倉の急所" };
    view.rerender(<StudyPositionSavePanel />);

    expect(titleInput().value).toBe("矢倉の急所");
  });

  test("上書きに失敗して、読み直した同じ記録が戻っても、打った値を残す", async () => {
    saved = SAVED;
    updatePosition.mockImplementation(() => {
      saved = { ...SAVED };
      return Promise.reject(new Error("書き込めませんでした"));
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(<StudyPositionSavePanel />);
    fireEvent.change(titleInput(), { target: { value: "急所" } });
    await press("保存");
    view.rerender(<StudyPositionSavePanel />);

    expect(screen.getByText(/書き込めませんでした$/)).toBeTruthy();
    expect(titleInput().value).toBe("急所");
  });

  function renderClosingByTransition() {
    const titles: string[] = [];
    let close = () => {};
    function Host() {
      const [modal, setModal] = useState(params.modal);
      params.modal = modal;
      close = () => startTransition(() => setModal(undefined));
      return (
        <Profiler
          id="save"
          onRender={() =>
            titles.push(document.querySelector(".side-panel__title")?.textContent ?? "(closed)")
          }
        >
          <StudyPositionSavePanel />
        </Profiler>
      );
    }
    closeModal.mockImplementation(() => close());
    render(<Host />);
    return titles;
  }

  test("消して閉じるまで、見出しを変えない", async () => {
    saved = SAVED;
    deletePosition.mockImplementation(async () => {
      saved = null;
    });
    const titles = renderClosingByTransition();
    await press("削除");
    await pressConfirm();

    expect(titles[titles.length - 1]).toBe("(closed)");
    expect(titles.filter((t) => t === "局面を保存")).toEqual([]);
  });

  test("何も打たずに足して閉じるまで、見出しを変えない", async () => {
    addPosition.mockImplementation(async () => {
      saved = SAVED;
      return SAVED;
    });
    const titles = renderClosingByTransition();
    await press("保存");

    expect(titles[titles.length - 1]).toBe("(closed)");
    expect(titles.filter((t) => t === "課題局面を編集")).toEqual([]);
  });

  test("保存して閉じた後に開き直すと、また保存できる", async () => {
    addPosition.mockResolvedValue(SAVED);
    const view = render(<StudyPositionSavePanel />);
    await press("保存");
    expect(closeModal).toHaveBeenCalledTimes(1);

    params.modal = undefined;
    view.rerender(<StudyPositionSavePanel />);
    params.modal = "study-position-save";
    view.rerender(<StudyPositionSavePanel />);

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled).toBe(false);
  });

  test("閉じて開き直すと、打った値は消える", () => {
    const view = render(<StudyPositionSavePanel />);
    fireEvent.change(titleInput(), { target: { value: "急所" } });

    params.modal = undefined;
    view.rerender(<StudyPositionSavePanel />);
    params.modal = "study-position-save";
    view.rerender(<StudyPositionSavePanel />);

    expect(titleInput().value).toBe("");
  });

  describe("開いた後に盤が進んだとき（#998）", () => {
    function advanceBoard(view: ReturnType<typeof render>) {
      currentSfen = NEXT_SFEN;
      currentTesuu = 13;
      loadedAbsPath = "/root/別の対局.kif";
      view.rerender(<StudyPositionSavePanel />);
    }

    test("開いたときの局面に、打った値を保存する", async () => {
      addPosition.mockResolvedValue(SAVED);
      const view = render(<StudyPositionSavePanel />);
      fireEvent.change(titleInput(), { target: { value: "急所" } });

      advanceBoard(view);
      await press("保存");

      expect(addPosition).toHaveBeenCalledWith(
        expect.objectContaining({ sfen: SFEN, label: "急所" }),
      );
    });

    test("手数とファイル名を変えない", () => {
      const view = render(<StudyPositionSavePanel />);
      advanceBoard(view);

      expect(screen.getByText("対局.kif の 12手目")).toBeTruthy();
    });

    test("検討盤から開いた後に検討盤を終えても、手数とファイル名を出さない", () => {
      inTrial = true;
      const view = render(<StudyPositionSavePanel />);

      inTrial = false;
      advanceBoard(view);

      expect(document.querySelector(".sp-save__context")).toBeNull();
    });

    test("保存済みの局面の編集を続け、元の記録を上書きする", async () => {
      saved = SAVED;
      updatePosition.mockResolvedValue(SAVED);
      const view = render(<StudyPositionSavePanel />);
      fireEvent.change(titleInput(), { target: { value: "急所" } });

      advanceBoard(view);
      expect(screen.getByRole("heading").textContent).toBe("課題局面を編集");
      await press("保存");

      expect(updatePosition).toHaveBeenCalledWith(
        expect.objectContaining({ id: "p1", label: "急所" }),
      );
      expect(addPosition).not.toHaveBeenCalled();
    });

    test("閉じて開き直すと、進んだ後の局面を保存する", async () => {
      addPosition.mockResolvedValue(SAVED);
      const view = render(<StudyPositionSavePanel />);
      advanceBoard(view);

      params.modal = undefined;
      view.rerender(<StudyPositionSavePanel />);
      params.modal = "study-position-save";
      view.rerender(<StudyPositionSavePanel />);
      expect(screen.getByText("別の対局.kif の 13手目")).toBeTruthy();
      await press("保存");

      expect(addPosition).toHaveBeenCalledWith(expect.objectContaining({ sfen: NEXT_SFEN }));
    });
  });

  test("盤に局面が無いうちに開いたら、最初に載った局面を保存する", async () => {
    addPosition.mockResolvedValue(SAVED);
    currentSfen = null;
    const view = render(<StudyPositionSavePanel />);

    currentSfen = SFEN;
    view.rerender(<StudyPositionSavePanel />);
    currentSfen = NEXT_SFEN;
    view.rerender(<StudyPositionSavePanel />);
    await press("保存");

    expect(addPosition).toHaveBeenCalledWith(expect.objectContaining({ sfen: SFEN }));
  });

  describe("何かを入力した後に記録が届いたとき", () => {
    test.each([
      ["研究状態", () => fireEvent.click(screen.getByRole("radio", { name: "研究中" }))],
      ["タグ", () => fireEvent.change(tagsInput(), { target: { value: "終盤," } })],
      [
        "メモ",
        () => fireEvent.change(screen.getByLabelText("メモ"), { target: { value: "急所" } }),
      ],
    ])("%s だけでも、新しく保存する状態のままにする", (_, enter) => {
      const view = render(<StudyPositionSavePanel />);
      enter();

      saved = SAVED;
      view.rerender(<StudyPositionSavePanel />);

      expect(screen.getByRole("heading").textContent).toBe("局面を保存");
      expect(titleInput().value).toBe("");
    });
  });

  const pressSaveKey = () =>
    act(async () => {
      fireEvent.keyDown(titleInput(), { key: "Enter", code: "Enter", ctrlKey: true });
    });

  test("保存している間と、保存する局面が無い間は、キーでも保存しない", async () => {
    addPosition.mockReturnValue(new Promise(() => {}));
    currentSfen = null;
    render(<KeybindingReceiver />);
    const view = render(<StudyPositionSavePanel />);
    await pressSaveKey();
    expect(addPosition).not.toHaveBeenCalled();

    currentSfen = SFEN;
    view.rerender(<StudyPositionSavePanel />);
    await pressSaveKey();
    await pressSaveKey();
    expect(addPosition).toHaveBeenCalledTimes(1);
  });

  test("保存している間は、削除のボタンを出さない。削除している間は、保存していると表示しない", async () => {
    saved = SAVED;
    updatePosition.mockReturnValue(new Promise(() => {}));
    deletePosition.mockReturnValue(new Promise(() => {}));
    const view = render(<StudyPositionSavePanel />);
    await press("保存");
    expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
    view.unmount();

    render(<StudyPositionSavePanel />);
    await press("削除");
    await pressConfirm();
    expect(screen.queryByRole("button", { name: "保存しています" })).toBeNull();
  });

  test("保存している間は、キャンセルを押せない", async () => {
    addPosition.mockReturnValue(new Promise(() => {}));
    render(<StudyPositionSavePanel />);
    await press("保存");

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "キャンセル" }).disabled).toBe(
      true,
    );
  });

  test("保存に失敗した後、もう一度保存できる。保存している間は、前の理由を消す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    addPosition.mockRejectedValueOnce(new Error("書き込めませんでした"));
    render(<StudyPositionSavePanel />);
    await press("保存");
    expect(screen.getByRole("alert")).toBeTruthy();

    addPosition.mockReturnValue(new Promise(() => {}));
    await press("保存");

    expect(addPosition).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("編集している記録が別の記録に入れ替わったら、失敗の理由と削除の確認を消す", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    saved = SAVED;
    updatePosition.mockRejectedValue(new Error("書き込めませんでした"));
    const view = render(<StudyPositionSavePanel />);
    await press("保存");
    await press("削除");
    expect(screen.getByRole("dialog", { name: /削除しますか/ })).toBeTruthy();

    saved = { ...SAVED, id: "p2", label: "別の記録" };
    view.rerender(<StudyPositionSavePanel />);

    expect(titleInput().value).toBe("別の記録");
    expect(screen.queryByText(/書き込めませんでした$/)).toBeNull();
    expect(screen.queryByRole("dialog", { name: /削除しますか/ })).toBeNull();
  });
});
