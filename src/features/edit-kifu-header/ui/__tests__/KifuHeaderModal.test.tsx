// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import type { JKFData } from "@/entities/kifu/model/jkf";
import {
  applyKifuHeaderChanges,
  readKifuHeaderFields,
  type KifuHeaderChanges,
} from "@/entities/kifu/lib/kifuHeaderFields";
import { pendingWork } from "@/shared/lib/pendingWork";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

const closeModal = vi.fn();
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

const game: {
  jkf: JKFData;
  loadedAbsPath: string | null;
  rewriteHeader: (changes: KifuHeaderChanges) => AsyncResult<void, string>;
} = {
  jkf: { header: {}, moves: [{}] },
  loadedAbsPath: "/w/対局.kif",
  rewriteHeader: async () => Ok(undefined),
};
let written: Record<string, string>[] = [];
const writeAndSucceed = async (changes: KifuHeaderChanges) => {
  written.push(applyKifuHeaderChanges(game.jkf, changes));
  return Ok(undefined);
};

vi.mock("@/entities/game", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/game")>();
  return {
    ...actual,
    useGame: () =>
      ({
        state: { loadedAbsPath: game.loadedAbsPath },
        view: { kifu: game.jkf ? { headerForm: () => readKifuHeaderFields(game.jkf) } : null },
        rewriteHeader: game.rewriteHeader,
      }) as unknown as ReturnType<typeof import("@/entities/game").useGame>,
  } satisfies typeof import("@/entities/game");
});

let kifuFormat: "kif" | "csa" = "kif";
vi.mock("@/entities/file-tree", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/file-tree")>();
  return {
    ...actual,
    useFileTree: () =>
      ({ kifuFormat }) as unknown as ReturnType<typeof import("@/entities/file-tree").useFileTree>,
  } satisfies typeof import("@/entities/file-tree");
});

let settled: Promise<void> = Promise.resolve();
const settledFor = vi.fn((_path: string) => settled);
vi.mock("@/entities/kifu/api/write", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/kifu/api/write")>();
  return {
    ...actual,
    writesToFileSettled: (path: string) => settledFor(path),
  } satisfies typeof import("@/entities/kifu/api/write");
});

const { default: KifuHeaderModal } = await import("@/features/edit-kifu-header/ui/KifuHeaderModal");
const { useKeybindingReceiver } = await import("@/entities/keybinding");

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
  params.modal = "kifu-header";
  game.jkf = { header: { 先手: "先手の人", 棋戦: "竜王戦" }, moves: [{}] };
  game.loadedAbsPath = "/w/対局.kif";
  game.rewriteHeader = writeAndSucceed;
  written = [];
  kifuFormat = "kif";
  settled = Promise.resolve();
  settledFor.mockClear();
  closeModal.mockReset();
});
afterEach(() => {
  cleanup();
  forgetKeybindingsFile();
});

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /^保存/ });
async function save() {
  await act(async () => {
    fireEvent.click(saveButton());
  });
}

describe("開く", () => {
  test("題とファイル名を出し、各欄に棋譜の値を入れ、最初の欄に焦点を入れる（AC-M1、AC-M4）", () => {
    render(<KifuHeaderModal />);

    expect(screen.getByRole("heading", { name: "棋譜の情報を編集" })).toBeTruthy();
    expect(screen.getByText("対局.kif")).toBeTruthy();
    expect(field("先手").value).toBe("先手の人");
    expect(field("棋戦").value).toBe("竜王戦");
    expect(field("後手").value).toBe("");
    expect(document.activeElement).toBe(field("先手"));
  });

  test("平手でない手合割では、対局者の欄の名前を下手・上手にする（AC-M5）", () => {
    game.jkf = { header: { 下手: "下手の人" }, initial: { preset: "KY" }, moves: [{}] } as JKFData;
    render(<KifuHeaderModal />);

    expect(field("下手").value).toBe("下手の人");
    expect(field("上手")).toBeTruthy();
    expect(field("下手の省略名")).toBeTruthy();
    expect(field("上手の省略名")).toBeTruthy();
    expect(screen.queryByLabelText("先手")).toBeNull();
  });

  test("欄に無いヘッダの欄を、そのほかの欄に読むだけで出す（AC-M6）", () => {
    game.jkf = { header: { 備考: "研究会の記録", tags: "研究" }, moves: [{}] };
    render(<KifuHeaderModal />);

    const others = screen.getByRole("region", { name: /そのほかの欄/ });
    expect(others.textContent).toContain("研究会の記録");
    expect(others.querySelector("input")).toBeNull();
    expect(screen.queryByText("保存すると残りません")).toBeNull();
  });

  test("そのほかの欄が無ければ、見出しごと出さない", () => {
    render(<KifuHeaderModal />);
    expect(screen.queryByText("そのほかの欄")).toBeNull();
  });
});

describe("保存", () => {
  test("変えた欄だけを当てて書き、閉じる（AC-M7）。ほかの欄は名前も値も変えない（AC-M6）", async () => {
    game.jkf = { header: { 先手: "先手の人", 備考: "研究会", tags: "研究" }, moves: [{}] };
    render(<KifuHeaderModal />);

    type("後手", "後手の人");
    await save();

    expect(written).toEqual([{ 先手: "先手の人", 備考: "研究会", tags: "研究", 後手: "後手の人" }]);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("空にした欄はファイルから外す（AC-M9）", async () => {
    render(<KifuHeaderModal />);

    type("棋戦", "");
    await save();

    expect(written).toEqual([{ 先手: "先手の人" }]);
  });

  test("どの欄も変えなければ書かずに閉じる。日時を打ち直しただけも同じ（AC-M10）", async () => {
    game.jkf = { header: { 開始日時: "2024/08/31 10:00:00" }, moves: [{}] };
    render(<KifuHeaderModal />);

    type("開始日時", "2024/8/31 10:00");
    await save();

    expect(written).toEqual([]);
    expect(settledFor).not.toHaveBeenCalled();
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("決まった形でない日時は、触らなければ同じ文字で残る（AC-M11）", async () => {
    game.jkf = { header: { 開始日時: "2024年8月31日(土)" }, moves: [{}] };
    render(<KifuHeaderModal />);

    type("棋戦", "竜王戦");
    await save();

    expect(written).toEqual([{ 開始日時: "2024年8月31日(土)", 棋戦: "竜王戦" }]);
  });

  test("日時は決まった形にして書く（AC-M12）", async () => {
    render(<KifuHeaderModal />);

    type("開始日時", "2024/8/31 9:05");
    await save();

    expect(written[0]["開始日時"]).toBe("2024/08/31 09:05:00");
  });

  test("受けない日時は書かず、欄の下に断りを出し、その欄に焦点を移す（AC-M13）", async () => {
    render(<KifuHeaderModal />);

    type("終了日時", "8月31日");
    await save();

    expect(written).toEqual([]);
    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.getByText("2024/08/31 か 2024/08/31 10:00 の形で入力してください")).toBeTruthy();
    expect(field("終了日時").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field("終了日時"));
  });

  test("断りの文は、その欄を変えたら消え、ほかの欄の断りは残る", async () => {
    render(<KifuHeaderModal />);

    type("開始日時", "x");
    type("終了日時", "y");
    await save();
    type("開始日時", "2024/08/31");

    expect(field("開始日時").getAttribute("aria-invalid")).toBeNull();
    expect(field("終了日時").getAttribute("aria-invalid")).toBe("true");
  });

  test("書き終わるまで、欄と押すものは無効で、保存は「保存中…」になり、Esc で閉じない（AC-M14）", async () => {
    game.rewriteHeader = () => new Promise(() => {});
    render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    await save();

    expect(saveButton().textContent).toBe("保存中…");
    expect(saveButton().disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "キャンセル" }).disabled).toBe(
      true,
    );
    expect(field("棋戦").disabled).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(closeModal).not.toHaveBeenCalled();
  });

  test("書けなかったら閉じず、入力を残し、押すものの左に理由を出す（AC-M15）", async () => {
    game.rewriteHeader = async () => Err("Permission denied");
    render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    await save();

    expect(closeModal).not.toHaveBeenCalled();
    expect(field("棋戦").value).toBe("名人戦");
    expect(screen.getByRole("alert").textContent).toBe(
      "棋譜の情報を保存できませんでした（Permission denied）。もう一度「保存」を押してください。",
    );
    expect(saveButton().disabled).toBe(false);
  });

  test("失敗の文は、次に保存を押したら消す", async () => {
    game.rewriteHeader = async () => Err("Permission denied");
    render(<KifuHeaderModal />);
    type("棋戦", "名人戦");
    await save();
    expect(screen.getByRole("alert")).toBeTruthy();

    type("開始日時", "8月31日");
    await save();

    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("書いている間に既定のキーを押しても、2本目を書かない", async () => {
    const userAgent = vi
      .spyOn(navigator, "userAgent", "get")
      .mockReturnValue("Macintosh; Intel Mac OS X 10_15_7");
    onTestFinished(() => userAgent.mockRestore());
    const rewrite = vi.fn(() => new Promise<never>(() => {}));
    game.rewriteHeader = rewrite;
    render(<KeybindingReceiver />);
    render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    await save();
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: "Enter",
        code: "Enter",
        metaKey: true,
      });
    });

    expect(rewrite).toHaveBeenCalledTimes(1);
  });

  test("先に始まった書き込みが返るまで書かず、返った後の棋譜に当てる（AC-M22）", async () => {
    let finish: () => void = () => {};
    settled = new Promise((resolve) => {
      finish = resolve;
    });
    const stale = vi.fn(writeAndSucceed);
    game.rewriteHeader = stale;
    const { rerender } = render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    await save();
    expect(settledFor).toHaveBeenCalledWith("/w/対局.kif");
    expect(written).toEqual([]);

    game.jkf = { header: { 先手: "先手の人", 棋戦: "竜王戦" }, moves: [{ comments: ["書いた"] }] };
    game.rewriteHeader = writeAndSucceed;
    rerender(<KifuHeaderModal />);

    await act(async () => {
      finish();
      await settled;
    });

    expect(stale).not.toHaveBeenCalled();
    expect(written).toEqual([{ 先手: "先手の人", 棋戦: "名人戦" }]);
  });

  test.each([
    ["macOS", "Macintosh; Intel Mac OS X 10_15_7", { metaKey: true }],
    ["Windows", "Windows NT 10.0; Win64; x64", { ctrlKey: true }],
  ])("%s は既定のキーでも保存する（AC-M8）", async (_, agent, mod) => {
    const userAgent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    onTestFinished(() => userAgent.mockRestore());
    render(<KeybindingReceiver />);
    render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    await act(async () => {
      fireEvent.keyDown(field("棋戦"), { key: "Enter", code: "Enter", ...mod });
    });

    expect(written).toHaveLength(1);
  });

  test("日本語の変換中に押した既定のキーでは保存しない（AC-M8）", async () => {
    const userAgent = vi
      .spyOn(navigator, "userAgent", "get")
      .mockReturnValue("Macintosh; Intel Mac OS X 10_15_7");
    onTestFinished(() => userAgent.mockRestore());
    render(<KeybindingReceiver />);
    render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    await act(async () => {
      fireEvent.keyDown(field("棋戦"), {
        key: "Enter",
        code: "Enter",
        metaKey: true,
        isComposing: true,
      });
    });

    expect(written).toEqual([]);
  });
});

describe("CSA の棋譜", () => {
  beforeEach(() => {
    kifuFormat = "csa";
  });

  test("省略名と表題の欄を無効にし、欄の上に理由を出す（AC-M16）", () => {
    game.jkf = { header: { 表題: "残っていた値" }, moves: [{}] };
    render(<KifuHeaderModal />);

    expect(field("先手の省略名").disabled).toBe(true);
    expect(field("後手の省略名").disabled).toBe(true);
    expect(field("表題").disabled).toBe(true);
    expect(field("表題").value).toBe("残っていた値");
    expect(field("棋戦").disabled).toBe(false);
    expect(screen.getByText("CSA の棋譜には、省略名・表題・タグを保存できません")).toBeTruthy();
  });

  test("形の合わない持ち時間を断り、06:00+60 の形なら書く（AC-M17）", async () => {
    render(<KifuHeaderModal />);

    type("持ち時間", "各6時間");
    await save();
    expect(written).toEqual([]);
    expect(screen.getByText("CSA の棋譜では、06:00+60 の形で入力してください")).toBeTruthy();

    type("持ち時間", "06:00+60");
    await save();
    expect(written[0]["持ち時間"]).toBe("06:00+60");
  });

  test("そのほかの欄の見出しの横に「保存すると残りません」を出す（AC-M18）", () => {
    game.jkf = { header: { 備考: "メモ" }, moves: [{}] };
    render(<KifuHeaderModal />);

    expect(screen.getByText("保存すると残りません")).toBeTruthy();
  });

  test("KIF の棋譜では、どの欄も無効にせず、知らせも出さない", () => {
    kifuFormat = "kif";
    render(<KifuHeaderModal />);

    expect(field("表題").disabled).toBe(false);
    expect(screen.queryByText("CSA の棋譜には、省略名・表題・タグを保存できません")).toBeNull();
  });
});

describe("タグ", () => {
  const tagsInput = () => document.querySelector<HTMLInputElement>("#kifu-header-tags")!;
  const shownTags = () =>
    screen
      .queryAllByRole("button", { name: /を削除$/ })
      .map((b) => b.getAttribute("aria-label")!.replace(/を削除$/, ""));
  const typeTag = (value: string) => fireEvent.change(tagsInput(), { target: { value } });

  beforeEach(() => {
    game.jkf = { header: { 先手: "先手の人", tags: "研究,角換わり" }, moves: [{}] };
  });

  test("ファイルの `tags` をタグの欄に出し、名前の下に数を出す。そのほかの欄には出さない（AC-M26）", () => {
    game.jkf = { header: { 先手: "先手の人", tags: "研究,角換わり", 備考: "メモ" }, moves: [{}] };
    render(<KifuHeaderModal />);

    expect(shownTags()).toEqual(["研究", "角換わり"]);
    expect(screen.getByText("2/10")).toBeTruthy();
    expect(screen.getByText("備考")).toBeTruthy();
    expect(screen.queryByText("tags")).toBeNull();
    expect(screen.queryByText("研究,角換わり")).toBeNull();
  });

  test("Enter で足したタグを、カンマでつないで書く（AC-M27）", async () => {
    render(<KifuHeaderModal />);

    typeTag("腰掛け銀");
    fireEvent.keyDown(tagsInput(), { key: "Enter" });
    await save();

    expect(written).toEqual([{ 先手: "先手の人", tags: "研究,角換わり,腰掛け銀" }]);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("✕ で外したタグを書かず、全部外したら `tags` の欄を外す（AC-M28）", async () => {
    render(<KifuHeaderModal />);

    fireEvent.click(screen.getByRole("button", { name: "研究を削除" }));
    await save();
    expect(written[0]).toEqual({ 先手: "先手の人", tags: "角換わり" });

    cleanup();
    written = [];
    render(<KifuHeaderModal />);
    fireEvent.click(screen.getByRole("button", { name: "研究を削除" }));
    fireEvent.click(screen.getByRole("button", { name: "角換わりを削除" }));
    await save();
    expect(written[0]).toEqual({ 先手: "先手の人" });
  });

  test("カンマか読点で区切った文字を貼り付けると、全部をタグにする（AC-M29）", () => {
    game.jkf = { header: {}, moves: [{}] };
    render(<KifuHeaderModal />);

    typeTag("研究,角換わり、終盤");

    expect(shownTags()).toEqual(["研究", "角換わり", "終盤"]);
  });

  test("打ちかけの文字は、保存を押すとタグに変えて書く（AC-M30）", async () => {
    render(<KifuHeaderModal />);

    typeTag(" 終盤 ");
    await save();

    expect(written[0].tags).toBe("研究,角換わり,終盤");
  });

  test("ほかの欄が断られても、打ちかけの文字はタグに変わって残る", async () => {
    render(<KifuHeaderModal />);

    typeTag("終盤");
    type("開始日時", "8月31日");
    await save();

    expect(written).toEqual([]);
    expect(shownTags()).toEqual(["研究", "角換わり", "終盤"]);
    expect(tagsInput().value).toBe("");
  });

  test("タグの並びを変えなければ、空白入りの `tags` を書き直さない（AC-M31）", async () => {
    game.jkf = { header: { tags: "研究, 角換わり" }, moves: [{}] };
    render(<KifuHeaderModal />);

    type("棋戦", "竜王戦");
    await save();

    expect(written).toEqual([{ tags: "研究, 角換わり", 棋戦: "竜王戦" }]);
  });

  test("もうあるタグと同じ文字を打っただけなら、書かずに閉じる", async () => {
    render(<KifuHeaderModal />);

    typeTag("研究");
    await save();

    expect(written).toEqual([]);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  test("CSA の棋譜ではタグの欄に打てない（AC-M32）", () => {
    kifuFormat = "csa";
    game.jkf = { header: {}, moves: [{}] };
    render(<KifuHeaderModal />);

    expect(tagsInput().disabled).toBe(true);
    expect(screen.getByText("CSA の棋譜には、省略名・表題・タグを保存できません")).toBeTruthy();
  });

  test("タグが10個あれば打てず、1つ外すと打てる（AC-M33）", () => {
    const ten = Array.from({ length: 10 }, (_, i) => `t${i}`);
    game.jkf = { header: { tags: ten.join(",") }, moves: [{}] };
    render(<KifuHeaderModal />);

    expect(tagsInput().readOnly).toBe(true);
    expect(tagsInput().placeholder).toBe("最大タグ数に達しました");

    fireEvent.click(screen.getByRole("button", { name: "t0を削除" }));
    expect(tagsInput().readOnly).toBe(false);
  });

  test("書いている間は、タグの欄に打てず、タグも外せない", async () => {
    let finish: () => void = () => {};
    game.rewriteHeader = (changes) =>
      new Promise((resolve) => {
        finish = () => {
          written.push(applyKifuHeaderChanges(game.jkf, changes));
          resolve(Ok(undefined));
        };
      });
    render(<KifuHeaderModal />);

    typeTag("終盤");
    await save();

    expect(tagsInput().disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "研究を削除" }).disabled).toBe(
      true,
    );
    await act(async () => finish());
  });

  test("打ちかけの文字だけでも、閉じる前の確認に「棋譜の情報」を届ける。もうあるタグと同じ文字なら届けない（AC-M34）", () => {
    render(<KifuHeaderModal />);

    typeTag("終盤");
    expect(pendingWork().unsavedInputs).toContain("棋譜の情報");

    typeTag("研究");
    expect(pendingWork().unsavedInputs).not.toContain("棋譜の情報");

    typeTag("   ");
    expect(pendingWork().unsavedInputs).not.toContain("棋譜の情報");
  });
});

describe("閉じる", () => {
  test("キャンセルは入力を捨てて閉じ、書かない（AC-M20）", () => {
    render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(written).toEqual([]);
  });

  test("Esc は入力を捨てて閉じ、書かない（AC-M20）", () => {
    render(<KifuHeaderModal />);

    type("棋戦", "名人戦");
    fireEvent.keyDown(field("棋戦"), { key: "Escape", code: "Escape" });

    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(written).toEqual([]);
  });

  test("閉じてから開き直すと、ファイルの値を出す（AC-M20）", () => {
    const { rerender } = render(<KifuHeaderModal />);
    type("棋戦", "名人戦");

    params.modal = undefined;
    rerender(<KifuHeaderModal />);
    params.modal = "kifu-header";
    rerender(<KifuHeaderModal />);

    expect(field("棋戦").value).toBe("竜王戦");
  });

  test("欄を変えている間だけ、閉じる前の確認に「棋譜の情報」を届ける（AC-M21）", () => {
    render(<KifuHeaderModal />);
    expect(pendingWork().unsavedInputs).not.toContain("棋譜の情報");

    type("棋戦", "名人戦");
    expect(pendingWork().unsavedInputs).toContain("棋譜の情報");

    type("棋戦", "竜王戦 ");
    expect(pendingWork().unsavedInputs).not.toContain("棋譜の情報");
  });
});

test("モーダルの外を押しても閉じない", () => {
  render(<KifuHeaderModal />);
  fireEvent.click(document.querySelector<HTMLElement>(".modal__overlay")!);

  expect(closeModal).not.toHaveBeenCalled();
});

test("日時の欄だけに、入力の例を表示する", () => {
  render(<KifuHeaderModal />);

  expect(field("開始日時").placeholder).toBe("2024/08/31 10:00");
  expect(field("終了日時").placeholder).toBe("2024/08/31 10:00");
  expect(field("棋戦").placeholder).toBe("");
});

test("書き込めない値の理由を、入力欄の説明として示す", async () => {
  render(<KifuHeaderModal />);
  type("終了日時", "8月31日");
  await save();

  const described = field("終了日時").getAttribute("aria-describedby");
  expect(document.getElementById(described ?? "")?.textContent).toBe(
    "2024/08/31 か 2024/08/31 10:00 の形で入力してください",
  );
});

test("開いている間に棋譜の情報が変わっても、開いた時点の値と比べて、変更があるかどうかを決める", async () => {
  const { rerender } = render(<KifuHeaderModal />);

  game.jkf = { header: { 先手: "別の人", 棋戦: "名人戦" }, moves: [{}] };
  rerender(<KifuHeaderModal />);

  expect(field("棋戦").value).toBe("竜王戦");
  expect(pendingWork().unsavedInputs).not.toContain("棋譜の情報");
  await save();
  expect(written).toEqual([]);
});
