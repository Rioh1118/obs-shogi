// @vitest-environment happy-dom
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Modal from "@/shared/ui/Modal";
import FolderField from "@/shared/ui/Form/FolderField";

/**
 * フォルダの欄（仕様: 保存先フォルダの欄の「打つ」「選ぶ・閉じる」、AC-9・AC-11・AC-12・AC-16）。
 * 欄はモーダルの中で使うので、Escape がモーダルを閉じないことも同じ組み立てで見る。
 */

/** 木の並びのフォルダ。件数で見る絞り込みは `folderMatch.test.ts` が 97 件の見本で見る */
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
  test("語の全部を含むフォルダだけに絞り、件数を見出しに出す（AC-9）", () => {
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
    // 親の部分と最後の名前の境で切れるので、2つに分かれる
    expect(hits.join("")).toBe("2026/12");
  });
});

describe("選ぶ・閉じる", () => {
  test("↑↓ は選びかけの行だけを動かし、Enter で決める（AC-11）", () => {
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

  test("Esc は決めずに一覧だけを閉じ、モーダルは閉じない（AC-11・AC-12）", () => {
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

  test("Tab は決めずに閉じる（AC-11）", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    key("ArrowDown");
    key("Tab");

    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("外を押すと決めずに閉じる（AC-11）", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    fireEvent.pointerDown(screen.getByRole("button", { name: "作成" }));

    expect(field().getAttribute("aria-expanded")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("変換を確定する Enter では決めない（AC-16）", () => {
    const { onChange } = renderInModal();
    fireEvent.click(field());
    // 当たる行がある状態で押す。当たりが無いと、変換を見ていなくても何も決まらない
    typeQuery("研究");
    key("Enter", { keyCode: 229 });
    key("Enter", { isComposing: true });

    expect(onChange).not.toHaveBeenCalled();
    expect(field().getAttribute("aria-expanded")).toBe("true");
  });
});

describe("最近使った場所（AC-8）", () => {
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
