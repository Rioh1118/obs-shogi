// @vitest-environment happy-dom
import { Profiler, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import Modal from "@/shared/ui/Modal";
import FolderField from "@/shared/ui/Form/FolderField";
import type { FolderPickOutcome } from "@/shared/ui/Form/useFolderPick";

const FOLDERS = [
  "",
  "プロ",
  ...["2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"].map(
    (year) => `プロ/${year}`,
  ),
  "対局",
  "将棋ウォーズ",
  "将棋ウォーズ/2025",
  "将棋ウォーズ/2025/12",
  "将棋ウォーズ/2026",
  "将棋ウォーズ/2026/11",
  "将棋ウォーズ/2026/12",
  "研究",
].map((value) => ({ value }));

beforeEach(() => {
  const root = document.createElement("div");
  root.id = "modal-root";
  document.body.append(root);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.getElementById("modal-root")?.remove();
});

function renderInModal(initial = "研究", recent: readonly string[] = []) {
  const onChange = vi.fn<(value: string) => void>();
  const onClose = vi.fn();

  function Form() {
    const [value, setValue] = useState(initial);
    return (
      <Modal onClose={onClose} label="棋譜を作成">
        <FolderField
          label="保存先"
          id="dir"
          value={value}
          folders={FOLDERS}
          recent={recent}
          separator="/"
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
        <button type="button">作成</button>
      </Modal>
    );
  }

  render(<Form />);
  return { onChange, onClose };
}

const field = () => screen.getByRole<HTMLInputElement>("combobox", { name: "保存先" });
const rows = () =>
  screen.queryAllByRole("option").map((option) => option.firstElementChild?.textContent);
const activeRow = () => {
  const id = field().getAttribute("aria-activedescendant");
  return id ? document.getElementById(id)?.firstElementChild?.textContent : undefined;
};
const key = (name: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(field(), { key: name, ...init });
const typeQuery = (text: string) => fireEvent.change(field(), { target: { value: text } });

describe("開く", () => {
  test("閉じている欄は値を区切りの字から見せる", () => {
    renderInModal("将棋ウォーズ/2026/12");
    expect(field().value).toBe("/将棋ウォーズ/2026/12");
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });

  test("押すと開き、欄を空にして全部のフォルダを木の並びで出す", () => {
    renderInModal();
    fireEvent.click(field());

    expect(field().getAttribute("aria-expanded")).toBe("true");
    expect(field().value).toBe("");
    expect(field().placeholder).toBe("フォルダ名で絞り込む");
    expect(screen.getByText(`すべてのフォルダ（${FOLDERS.length}）`)).toBeTruthy();
    expect(rows()).toHaveLength(FOLDERS.length);
    expect(rows()[0]).toBe("/");
  });

  test("Enter・Space・↓ でも開く。開くと選びかけの行は今の値の行", () => {
    for (const name of ["Enter", " ", "ArrowDown"]) {
      renderInModal("対局");
      key(name);
      expect(field().getAttribute("aria-expanded")).toBe("true");
      expect(activeRow()).toBe("/対局");
      cleanup();
    }
  });

  test("修飾キーを付けた ↓ では開かない（⌥↓ はキーの割り当てのもの）", () => {
    renderInModal();
    key("ArrowDown", { altKey: true });
    expect(field().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("打つ", () => {
  test("語の全部を含むフォルダだけに絞り、件数を見出しに出す（AC-F9）", () => {
    renderInModal();
    fireEvent.click(field());

    typeQuery("2026/12");
    expect(rows()).toEqual(["/将棋ウォーズ/2026/12"]);
    expect(screen.getByText("1 件")).toBeTruthy();

    typeQuery("ウォ 12");
    expect(rows()).toEqual(["/将棋ウォーズ/2025/12", "/将棋ウォーズ/2026/12"]);
  });

  test("当たりが無ければそう出し、Enter では何も決めない", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    typeQuery("存在しない");

    expect(screen.getByText("当たるフォルダはありません")).toBeTruthy();
    key("Enter");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("打つたびに選びかけの行は当たった先頭へ", () => {
    renderInModal();
    fireEvent.click(field());
    typeQuery("2026");
    expect(activeRow()).toBe("/プロ/2026");
  });

  test("当たった字を太く示す", () => {
    renderInModal();
    fireEvent.click(field());
    typeQuery("2026/12");
    const hits = [...document.querySelectorAll(".folder-field__hit")].map(
      (part) => part.textContent,
    );
    expect(hits.join("")).toBe("2026/12");
  });
});

describe("選ぶ・閉じる", () => {
  test("↑↓ は選びかけの行だけを動かし、Enter で決める（AC-F11）", () => {
    const { onChange } = renderInModal("");
    key("ArrowDown");
    key("ArrowDown");
    expect(activeRow()).toBe("/プロ");
    expect(onChange).not.toHaveBeenCalled();

    key("Enter");
    expect(onChange).toHaveBeenCalledWith("プロ");
    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(field().value).toBe("/プロ");
  });

  test("端で止まり、回らない。PageDown は 10 行", () => {
    renderInModal("");
    key("ArrowDown");
    key("ArrowUp");
    expect(activeRow()).toBe("/");
    key("PageDown");
    expect(activeRow()).toBe("/プロ/2024");
  });

  test("行を押すと決まる", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    typeQuery("2026/12");
    fireEvent.click(screen.getByRole("option"));
    expect(onChange).toHaveBeenCalledWith("将棋ウォーズ/2026/12");
  });

  test("Esc は決めずに一覧だけを閉じ、モーダルは閉じない（AC-F11・AC-F12）", () => {
    const { onChange, onClose } = renderInModal();
    fireEvent.click(field());
    typeQuery("2026");
    key("ArrowDown");
    key("Escape");

    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(field().value).toBe("/研究");
    expect(onChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("Tab は決めずに閉じる（AC-F11）", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    key("ArrowDown");
    key("Tab");

    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("外を押すと決めずに閉じる（AC-F11）", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    fireEvent.pointerDown(screen.getByRole("button", { name: "作成" }));

    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("変換を確定する Enter では決めない（AC-F16）", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    typeQuery("研究");
    key("Enter", { keyCode: 229 });
    key("Enter", { isComposing: true });

    expect(onChange).not.toHaveBeenCalled();
    expect(field().getAttribute("aria-expanded")).toBe("true");
  });
});

describe("最近使った場所（AC-F8）", () => {
  const RECENT = [
    "研究",
    "消えた",
    "対局",
    "研究",
    "プロ/2026",
    "",
    "将棋ウォーズ/2026/12",
    "プロ",
  ];

  test("開いた直後の先頭に、一覧にあるものを新しい順に5件まで出す。重なりと無いものは出さない", () => {
    renderInModal("対局", RECENT);
    fireEvent.click(field());

    const groups = screen.getAllByRole("group");
    expect(groups.map((group) => group.getAttribute("aria-labelledby"))).toEqual([
      "dir-recent",
      "dir-all",
    ]);
    expect(screen.getByRole("group", { name: "最近使った場所" })).toBeTruthy();
    expect(rows().slice(0, 5)).toEqual([
      "/研究",
      "/対局",
      "/プロ/2026",
      "/",
      "/将棋ウォーズ/2026/12",
    ]);
    expect(rows()).toHaveLength(5 + FOLDERS.length);
  });

  test("印は最近使った場所の先頭から始まり、↓ で見出しを越えてすべてのフォルダへ進む", () => {
    const { onChange } = renderInModal("対局", ["研究"]);
    key("ArrowDown");
    expect(activeRow()).toBe("/研究");

    key("ArrowDown");
    expect(activeRow()).toBe("/");
    key("Enter");
    expect(onChange).toHaveBeenCalledWith("");
  });

  test("0件なら見出しごと出さない", () => {
    renderInModal("対局", ["消えた"]);
    fireEvent.click(field());
    expect(screen.queryByRole("group", { name: "最近使った場所" })).toBeNull();
  });

  test("打っている間は出さず、当たったものだけを1つの見出しで出す", () => {
    renderInModal("対局", RECENT);
    fireEvent.click(field());
    typeQuery("2026/12");

    expect(screen.queryByRole("group", { name: "最近使った場所" })).toBeNull();
    expect(rows()).toEqual(["/将棋ウォーズ/2026/12"]);
  });
});

describe("値の状態", () => {
  test("一覧に無い値もそのまま見せ、断りを欄の下に出す", () => {
    render(
      <FolderField
        label="保存先"
        id="dir"
        value="消えた"
        folders={FOLDERS}
        separator="/"
        onChange={() => {}}
        problem="このフォルダはありません。ほかのフォルダを選択してください"
      />,
    );
    expect(field().value).toBe("/消えた");
    expect(screen.getByRole("alert").textContent).toBe(
      "このフォルダはありません。ほかのフォルダを選択してください",
    );
  });

  test("ワークスペースが無い（フォルダが無く、読み込み中でもない）と押せない", () => {
    render(
      <FolderField
        label="保存先"
        id="dir"
        value=""
        folders={[]}
        separator="/"
        onChange={() => {}}
      />,
    );
    expect(field().disabled).toBe(true);
  });

  test("Windows のワークスペースでは区切りを \\ で見せる", () => {
    render(
      <FolderField
        label="保存先"
        id="dir"
        value="研究/角換わり"
        folders={[{ value: "研究/角換わり" }]}
        separator={"\\"}
        onChange={() => {}}
      />,
    );
    expect(field().value).toBe("\\研究\\角換わり");
  });
});

describe("「選択…」（AC-F19〜AC-F23・AC-F26・AC-F27）", () => {
  function deferredPick() {
    let settle: (outcome: FolderPickOutcome) => void = () => {};
    const onPick = vi.fn(
      () =>
        new Promise<FolderPickOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    return { onPick, settle: (outcome: FolderPickOutcome) => act(async () => settle(outcome)) };
  }

  function renderWithPick(
    onPick: (value: string) => Promise<FolderPickOutcome>,
    props: { problem?: string | null; disabled?: boolean } = {},
  ) {
    const onChange = vi.fn<(value: string) => void>();
    function Form({ disabled = false }: { disabled?: boolean }) {
      const [value, setValue] = useState("研究");
      return (
        <FolderField
          label="保存先"
          id="dir"
          value={value}
          folders={FOLDERS}
          separator="/"
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
          problem={props.problem ?? null}
          disabled={disabled}
          onPick={onPick}
        />
      );
    }
    const view = render(<Form disabled={props.disabled} />);
    return {
      onChange,
      rerender: (disabled: boolean) => view.rerender(<Form disabled={disabled} />),
      view,
    };
  }

  const pickButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "選択…" });

  test("押すと一覧を閉じ、今の値を渡す。待つ間は沈んで二度押しできない", async () => {
    const { onPick, settle } = deferredPick();
    renderWithPick(onPick);
    fireEvent.click(field());
    fireEvent.click(pickButton());

    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(onPick).toHaveBeenCalledWith("研究");
    expect(pickButton().getAttribute("aria-busy")).toBe("true");
    fireEvent.click(pickButton());
    expect(onPick).toHaveBeenCalledTimes(1);

    await settle({ kind: "cancelled" });
    expect(pickButton().getAttribute("aria-busy")).toBeNull();
  });

  test("選べば値になり、焦点は「選択…」に戻る", async () => {
    const { onPick, settle } = deferredPick();
    const { onChange } = renderWithPick(onPick);
    fireEvent.click(pickButton());
    field().focus();

    await settle({ kind: "chosen", value: "将棋ウォーズ/2026/12" });

    expect(onChange).toHaveBeenCalledWith("将棋ウォーズ/2026/12");
    expect(document.activeElement).toBe(pickButton());
  });

  test("取り消したら何も変えない", async () => {
    const { onPick, settle } = deferredPick();
    const { onChange } = renderWithPick(onPick);
    fireEvent.click(pickButton());
    await settle({ kind: "cancelled" });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("断りは値の断りの下の2段目に出し、値を変えない。次に値を決めると消える（AC-F26）", async () => {
    const { onPick, settle } = deferredPick();
    const { onChange } = renderWithPick(onPick, { problem: "このフォルダはありません" });
    fireEvent.click(pickButton());
    await settle({ kind: "refused", message: "外です" });

    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      "このフォルダはありません",
      "外です",
    ]);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(field());
    key("Enter");
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      "このフォルダはありません",
    ]);
  });

  test("もう一度押すと、前の断りを消す", async () => {
    const { onPick, settle } = deferredPick();
    renderWithPick(onPick);
    fireEvent.click(pickButton());
    await settle({ kind: "refused", message: "外です" });
    fireEvent.click(pickButton());

    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("届く前に一覧で値を決めたら、届いた結末は捨てる（AC-F23）", async () => {
    const { onPick, settle } = deferredPick();
    const { onChange } = renderWithPick(onPick);
    fireEvent.click(pickButton());
    fireEvent.click(field());
    typeQuery("対局");
    key("Enter");
    onChange.mockClear();

    await settle({ kind: "chosen", value: "プロ" });
    expect(onChange).not.toHaveBeenCalled();
    expect(field().value).toBe("/対局");
  });

  test("届く前に一覧で今と同じ値を選び直しても、届いた断りは出さない（AC-F23）", async () => {
    const { onPick, settle } = deferredPick();
    renderWithPick(onPick);
    fireEvent.click(pickButton());
    fireEvent.click(field());
    typeQuery("研究");
    key("Enter");

    await settle({ kind: "refused", message: "外です" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("届く前に欄が押せなくなったら（送信を始めた）、届いた結末は捨てる（AC-F23）", async () => {
    const { onPick, settle } = deferredPick();
    const { onChange, rerender } = renderWithPick(onPick);
    fireEvent.click(pickButton());
    rerender(true);

    await settle({ kind: "refused", message: "外です" });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("押せなくなってから戻っても、その間に届いた結末は捨てる（AC-F23）", async () => {
    const { onPick, settle } = deferredPick();
    const { onChange, rerender } = renderWithPick(onPick);
    fireEvent.click(pickButton());
    rerender(true);
    rerender(false);

    await settle({ kind: "chosen", value: "プロ" });
    expect(onChange).not.toHaveBeenCalled();
  });

  test("OS の画面が開けず失敗しても、待ちを解いて断りを出し、もう一度押せる", async () => {
    let fail: (error: Error) => void = () => {};
    const onPick = vi.fn(
      () =>
        new Promise<FolderPickOutcome>((_, reject) => {
          fail = reject;
        }),
    );
    renderWithPick(onPick);
    fireEvent.click(pickButton());
    await act(async () => fail(new Error("portal")));

    expect(pickButton().getAttribute("aria-busy")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("保存先を選択できませんでした");
    fireEvent.click(pickButton());
    expect(onPick).toHaveBeenCalledTimes(2);
  });

  test("届く前に欄が消えても、何もしない（AC-F23）", async () => {
    const { onPick, settle } = deferredPick();
    const { onChange, view } = renderWithPick(onPick);
    fireEvent.click(pickButton());
    view.unmount();

    await settle({ kind: "chosen", value: "プロ" });
    expect(onChange).not.toHaveBeenCalled();
  });

  test("押せない欄では「選択…」も押せない（AC-F22）", () => {
    renderWithPick(vi.fn(), { disabled: true });
    expect(pickButton().disabled).toBe(true);
  });

  test("Tab の順は 欄 → 「選択…」（AC-F27）", () => {
    renderWithPick(vi.fn());
    const focusable = [...document.querySelectorAll<HTMLElement>("input, button")];
    expect(focusable).toEqual([field(), pickButton()]);
  });
});

describe("欄と一覧の操作", () => {
  const listbox = () => screen.queryByRole("listbox", { name: "保存先" });

  test("字のキーで開くと、いまの値を選択してから、空の欄で絞り込みを待つ", () => {
    renderInModal();
    const select = vi.spyOn(field(), "select");

    key("プ");

    expect(select).toHaveBeenCalledTimes(1);
    expect(field().value).toBe("");
    expect(activeRow()).toBe("/");
  });

  test("キーを押さずに入れた字（貼り付けなど）でも、開いて絞り込む", () => {
    renderInModal();

    typeQuery("対局");

    expect(rows()).toEqual(["/対局"]);
  });

  test("開いている欄をもう一度押しても、絞り込みを消さない", () => {
    renderInModal();
    typeQuery("対局");

    fireEvent.click(field());

    expect(field().value).toBe("対局");
  });

  test("右の印を押すと開き、もう一度押すと閉じる", () => {
    renderInModal();
    const mark = field().parentElement!.querySelector("svg")!;

    fireEvent.pointerDown(mark);
    expect(listbox()).toBeTruthy();
    expect(document.activeElement).toBe(field());

    fireEvent.pointerDown(mark);
    expect(listbox()).toBeNull();
  });

  test("一覧を押しても、欄の焦点を奪わない", () => {
    renderInModal();
    fireEvent.click(field());

    expect(fireEvent.pointerDown(listbox()!)).toBe(false);
  });

  test("開いている間も、修飾キーを付けたキーは処理しない", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    const before = activeRow();

    expect(key("ArrowUp", { altKey: true })).toBe(true);
    key("Enter", { metaKey: true });

    expect(activeRow()).toBe(before);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("行に重ねると選びかけになり、選びかけの行は見える所まで送る", () => {
    const scrolled: string[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this.id);
    });
    renderInModal();
    fireEvent.click(field());

    fireEvent.pointerMove(screen.getAllByRole("option")[2]);

    expect(field().getAttribute("aria-activedescendant")).toBe("dir-opt-2");
    expect(scrolled[scrolled.length - 1]).toBe("dir-opt-2");
  });

  test("開くたびに、一覧の高さを決めた後で、いまの値の行まで送る", () => {
    const scrolled: [string, boolean][] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push([this.id, listbox()!.parentElement!.style.maxHeight !== ""]);
    });
    renderInModal("研究");
    const last = `dir-opt-${FOLDERS.length - 1}`;

    fireEvent.click(field());
    expect(scrolled).toEqual([[last, true]]);

    key("Escape");
    fireEvent.click(field());
    expect(scrolled).toEqual([
      [last, true],
      [last, true],
    ]);
  });

  test("同じ行の上でポインタを動かしても、描き直さない", () => {
    const onRender = vi.fn();
    render(
      <Profiler id="field" onRender={onRender}>
        <FolderField
          label="保存先"
          id="dir"
          value=""
          folders={FOLDERS}
          separator="/"
          onChange={vi.fn()}
        />
      </Profiler>,
    );
    fireEvent.click(field());
    const row = screen.getAllByRole("option")[2];
    fireEvent.pointerMove(row);
    fireEvent.pointerMove(row); // React は、値が変わらない最初の1回を描き直すことがある
    onRender.mockClear();

    fireEvent.pointerMove(row);
    fireEvent.pointerMove(row);

    expect(onRender).not.toHaveBeenCalled();
  });

  test("一覧の幅は、開いた時点の欄の幅を下回らない", () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(320);
    renderInModal();

    fireEvent.click(field());

    expect(listbox()!.parentElement!.style.minWidth).toBe("320px");
  });

  test("閉じている間は、長いパスの末尾を見せる", () => {
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(900);
    renderInModal();

    expect(field().scrollLeft).toBe(900);
  });

  test("読み込み中でフォルダがまだ無ければ、開くとそう出す", () => {
    render(
      <FolderField
        label="保存先"
        id="dir"
        value=""
        folders={[]}
        separator="/"
        onChange={vi.fn()}
        loading
      />,
    );

    fireEvent.click(field());

    expect(screen.getByText("フォルダを読み込んでいます")).toBeTruthy();
    expect(rows()).toEqual([]);
  });

  test("「選択…」の結果が届く前に、呼び出し側が値を変えたら、結果を捨てる", async () => {
    let settle: (outcome: FolderPickOutcome) => void = () => {};
    const onPick = () => new Promise<FolderPickOutcome>((resolve) => (settle = resolve));
    const onChange = vi.fn();
    const at = (value: string) => (
      <FolderField
        label="保存先"
        id="dir"
        value={value}
        folders={FOLDERS}
        separator="/"
        onChange={onChange}
        onPick={onPick}
      />
    );
    const { rerender } = render(at("研究"));
    fireEvent.click(screen.getByRole("button", { name: "選択…" }));

    rerender(at("対局"));
    await act(async () => settle({ kind: "chosen", value: "プロ" }));

    expect(onChange).not.toHaveBeenCalled();
  });
});
