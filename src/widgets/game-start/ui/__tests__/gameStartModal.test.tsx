// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { EnginePreset } from "@/entities/engine-presets";
import type { FileTreeNode } from "@/entities/file-tree";
import type { GameSessionView, GameStartRequest, StartRefusal } from "@/entities/game-session";
import { ROOT_CURSOR, type CursorPath } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";
import type { FolderPickOutcome } from "@/shared/ui/Form/useFolderPick";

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

const env: {
  config: { game_start?: Record<string, unknown> | null; save_dir_recent?: string[] | null };
  saved: unknown[];
  pick: ReturnType<typeof vi.fn<(dir: string) => Promise<FolderPickOutcome>>>;
  presets: EnginePreset[];
  tree: FileTreeNode | null;
  jkf: JKFData | null;
  cursor: CursorPath | null;
  loadedAbsPath: string | null;
  inTrial: boolean;
  view: GameSessionView;
  refusal: StartRefusal | null;
  closeResult: () => AsyncResult<void>;
  analyzing: boolean;
  started: { request: GameStartRequest; target: unknown }[];
  notified: unknown[];
  saveResult: () => AsyncResult<void>;
  later: () => Promise<{ refusal: StartRefusal; undiscardedPath: string | null } | null>;
} = {} as never;

vi.mock("@/entities/app-config", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/app-config")>();
  return {
    ...actual,
    useAppConfig: () =>
      ({
        config: env.config,
        setGameStartConfig: async (patch: unknown) => {
          env.saved.push(patch);
          return env.saveResult();
        },
      }) as unknown as ReturnType<typeof import("@/entities/app-config").useAppConfig>,
  } satisfies typeof import("@/entities/app-config");
});

vi.mock("@/entities/engine-presets", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/engine-presets")>();
  return {
    ...actual,
    useEnginePresets: () =>
      ({ state: { presets: env.presets } }) as unknown as ReturnType<
        typeof import("@/entities/engine-presets").useEnginePresets
      >,
  } satisfies typeof import("@/entities/engine-presets");
});

vi.mock("@/entities/file-tree", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/file-tree")>();
  return {
    ...actual,
    useFileTree: () =>
      ({ fileTree: env.tree }) as unknown as ReturnType<
        typeof import("@/entities/file-tree").useFileTree
      >,
    usePickFolder: () => env.pick,
  } satisfies typeof import("@/entities/file-tree");
});

vi.mock("@/entities/game", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/game")>();
  return {
    ...actual,
    useGame: () =>
      ({
        state: { jkf: env.jkf, cursor: env.cursor, loadedAbsPath: env.loadedAbsPath },
        view: { trial: env.inTrial ? { rows: [], selected: 0 } : null },
      }) as unknown as ReturnType<typeof import("@/entities/game").useGame>,
  } satisfies typeof import("@/entities/game");
});

const closeSession = vi.fn(() => env.closeResult());
vi.mock("@/entities/game-session", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/game-session")>();
  return {
    ...actual,
    useGameSession: () =>
      ({
        view: env.view,
        startRefusal: async () => env.refusal,
        closeSession,
      }) as unknown as ReturnType<typeof import("@/entities/game-session").useGameSession>,
  } satisfies typeof import("@/entities/game-session");
});

vi.mock("@/features/game-record", async (importActual) => {
  const actual = await importActual<typeof import("@/features/game-record")>();
  return {
    ...actual,
    useGameRecord: () =>
      ({
        record: null,
        startRecordedGame: async (request: GameStartRequest, target: unknown) => {
          env.started.push({ request, target });
          return env.later();
        },
      }) as unknown as ReturnType<typeof import("@/features/game-record").useGameRecord>,
  } satisfies typeof import("@/features/game-record");
});

vi.mock("@/entities/analysis", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/analysis")>();
  return {
    ...actual,
    useAnalysis: () =>
      ({ state: { isAnalyzing: env.analyzing } }) as unknown as ReturnType<
        typeof import("@/entities/analysis").useAnalysis
      >,
    useAnalysisStatus: () =>
      ({ state: { isAnalyzing: env.analyzing } }) as unknown as ReturnType<
        typeof import("@/entities/analysis").useAnalysisStatus
      >,
  } satisfies typeof import("@/entities/analysis");
});

vi.mock("@/shared/lib/notification/useNotifications", async (importActual) => {
  const actual = await importActual<typeof import("@/shared/lib/notification/useNotifications")>();
  return {
    ...actual,
    useNotify: () => ({
      notify: (request: unknown) => env.notified.push(request),
      dismiss: () => {},
      dismissByKey: () => {},
    }),
  } satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { default: GameStartModal } = await import("@/widgets/game-start/ui/GameStartModal");

const HIRATE_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const fu = (x: number, y: number, color: 0 | 1) => ({
  from: { x, y },
  to: { x, y: color === 0 ? y - 1 : y + 1 },
  piece: "FU" as const,
  color,
});
const STUDY: JKFData = {
  header: {},
  moves: [{}, { move: fu(7, 7, 0) }, { move: fu(3, 3, 1) }, { special: "TORYO" }],
};
function preset(id: string, label: string, patch: Partial<EnginePreset> = {}): EnginePreset {
  return {
    id,
    label,
    profileName: "",
    enginePath: `/engines/${id}`,
    evalFilePath: "",
    bookEnabled: false,
    bookFilePath: null,
    options: {},
    ...patch,
  };
}
const YANE = preset("yane", "YaneuraOu V9.00 対局用");
const dir = (path: string, children: FileTreeNode[] = []): FileTreeNode => ({
  id: path,
  name: path.split("/").pop()!,
  path,
  isDirectory: true,
  children,
});

beforeEach(() => {
  params.modal = "game-start";
  Object.assign(env, {
    config: {},
    saved: [],
    pick: vi.fn(async () => ({ kind: "cancelled" as const })),
    presets: [YANE],
    tree: dir("/w", [dir("/w/研究")]),
    jkf: STUDY,
    cursor: { tesuu: 2, forkPointers: [] },
    loadedAbsPath: "/w/角換わり研究.kif",
    inTrial: false,
    view: { kind: "idle", eventsUnavailable: null },
    refusal: null,
    closeResult: async () => Ok(undefined),
    analyzing: false,
    started: [],
    notified: [],
    saveResult: async () => Ok(undefined),
    later: async () => null,
  });
  closeModal.mockReset();
  closeSession.mockClear();
});
afterEach(cleanup);

const startButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "対局を始める" });
const radio = (name: string) => screen.getByRole<HTMLButtonElement>("radio", { name });
const number = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(number(name), { target: { value } });
function choose(selectId: string, optionLabel: string) {
  fireEvent.click(document.getElementById(selectId)!);
  const option = within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .find((row) => (row.firstElementChild ?? row).textContent === optionLabel);
  if (!option) throw new Error(`行が無い: ${optionLabel}`);
  fireEvent.click(option);
}
const selected = (selectId: string) => {
  const field = document.getElementById(selectId)!;
  return field instanceof HTMLInputElement ? field.value : field.textContent;
};
const describedText = (field: HTMLElement) => {
  expect(field.getAttribute("aria-invalid")).toBe("true");
  return document.getElementById(field.getAttribute("aria-describedby")!)?.textContent;
};
async function start() {
  await act(async () => {
    fireEvent.click(startButton());
  });
}

describe("開く", () => {
  test("題「対局を始める」で開く。閉じていれば何も描かない（AC-P1）", () => {
    params.modal = undefined;
    const { container } = render(<GameStartModal />);
    expect(container.innerHTML).toBe("");
    cleanup();

    params.modal = "game-start";
    render(<GameStartModal />);
    expect(screen.getByRole("heading", { name: "対局を始める" })).toBeTruthy();
  });

  test("棋譜を開いていて記憶が無ければ、今の局面と、その説明が出る（AC-P2）", () => {
    render(<GameStartModal />);
    expect(radio("今の局面").getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByText(
        "角換わり研究.kif の2手目（☖３四歩の後）。先手番。初手からの2手を新しい棋譜へ写します",
      ),
    ).toBeTruthy();
  });

  test("保存していない棋譜の今の局面は、ファイル名の代わりに「開いている棋譜」と書く", () => {
    env.loadedAbsPath = null;
    render(<GameStartModal />);
    expect(screen.getByText(/^開いている棋譜 の2手目/)).toBeTruthy();
  });

  test("開くと、選んでいる開始局面にフォーカスが移る", () => {
    env.config = { game_start: { start: "handicap" } };
    render(<GameStartModal />);
    expect(document.activeElement).toBe(radio("手合割"));
  });

  test("棋譜を開いていなければ、今の局面は押せず、手合割の平手で、案内が出る（AC-P3）", () => {
    env.jkf = null;
    env.cursor = null;
    env.loadedAbsPath = null;
    render(<GameStartModal />);
    expect(radio("今の局面").disabled).toBe(true);
    expect(radio("手合割").getAttribute("aria-checked")).toBe("true");
    expect(selected("game-start-handicap")).toContain("平手");
    expect(screen.getByText("今の局面から始めるには、棋譜を開いてください")).toBeTruthy();
  });

  test("検討盤にいる間は、今の局面は押せず、手合割で、棋譜盤に戻る案内が出る（trial-board.md の AC-T5）", () => {
    env.inTrial = true;
    env.config = { game_start: { start: "current" } };
    render(<GameStartModal />);
    expect(radio("今の局面").disabled).toBe(true);
    expect(radio("手合割").getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByText("検討盤の局面からは対局を始められません。棋譜盤に戻ってください。"),
    ).toBeTruthy();
    expect(startButton().disabled).toBe(false);
  });

  test("初回の対局者・持ち時間・記録先は、仕様の表の既定", () => {
    render(<GameStartModal />);
    expect(selected("game-start-black")).toContain("人");
    expect(selected("game-start-white")).toContain("YaneuraOu V9.00 対局用");
    expect(number("秒読み（秒）").value).toBe("30");
    expect(screen.getByRole("button", { name: "1手30秒" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(selected("game-start-folder")).toContain("/対局");
    expect(selected("game-start-format")).toContain("kif");
  });
});

describe("開始局面", () => {
  test("手合割を選ぶと、棋譜の作成と同じ13種から選べる（AC-P4）", () => {
    render(<GameStartModal />);
    fireEvent.click(radio("手合割"));
    fireEvent.click(document.getElementById("game-start-handicap")!);
    expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(13);
  });

  test("手合割の欄は手合割を選んだときだけ、今の局面の説明は今の局面を選んだときだけ出る", () => {
    render(<GameStartModal />);
    expect(document.getElementById("game-start-handicap")).toBeNull();

    fireEvent.click(radio("手合割"));
    expect(document.getElementById("game-start-handicap")).not.toBeNull();
    expect(screen.queryByText(/角換わり研究\.kif の2手目/)).toBeNull();
  });

  test("矢印で手合割から今の局面へ戻れる", () => {
    render(<GameStartModal />);
    fireEvent.click(radio("手合割"));
    fireEvent.keyDown(radio("手合割"), { key: "ArrowRight" });
    expect(radio("今の局面").getAttribute("aria-checked")).toBe("true");
  });

  test("今の局面が終局の手の上なら、断りが出て押せない（AC-P9）", () => {
    env.cursor = { tesuu: 3, forkPointers: [] };
    render(<GameStartModal />);
    expect(
      screen.getByText(
        "この局面は終局しています（投了）。ほかの局面に移るか、開始局面で「手合割」を選択してください",
      ),
    ).toBeTruthy();
    expect(startButton().disabled).toBe(true);

    fireEvent.click(radio("手合割"));
    expect(startButton().disabled).toBe(false);
  });

  test.each(["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"])(
    "%s で隣の項目を選び、フォーカスも移る",
    (key) => {
      render(<GameStartModal />);
      radio("今の局面").focus();

      const notPrevented = fireEvent.keyDown(radio("今の局面"), { key });

      expect(notPrevented).toBe(false);
      expect(radio("手合割").getAttribute("aria-checked")).toBe("true");
      expect(document.activeElement).toBe(radio("手合割"));
    },
  );

  test("組は Tab で止まる所が1つ（選んだ項目だけ）", () => {
    render(<GameStartModal />);

    expect(radio("今の局面").getAttribute("tabindex")).toBe("0");
    expect(radio("手合割").getAttribute("tabindex")).toBe("-1");
  });

  test("棋譜を開いていなければ、押せない今の局面へは矢印でも移らない", () => {
    env.jkf = null;
    env.cursor = null;
    env.loadedAbsPath = null;
    render(<GameStartModal />);

    expect(fireEvent.keyDown(radio("手合割"), { key: "ArrowLeft" })).toBe(true);
    expect(radio("手合割").getAttribute("aria-checked")).toBe("true");
  });
});

describe("対局者", () => {
  test("選択肢は人と、設定の揃ったプリセットだけ（AC-P5）", () => {
    env.presets = [YANE, preset("broken", "揃っていない", { enginePath: "" })];
    render(<GameStartModal />);
    fireEvent.click(document.getElementById("game-start-black")!);
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["人", "YaneuraOu V9.00 対局用"]);
  });

  test("選んでいるプリセットを、選択肢に重ねて出さない", () => {
    render(<GameStartModal />);
    fireEvent.click(document.getElementById("game-start-white")!);
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["人", "YaneuraOu V9.00 対局用"]);
  });

  test("人を選ぶと名前の欄が出る。エンジンの対局者には出ない（AC-P5）", () => {
    render(<GameStartModal />);
    expect(screen.queryByLabelText("☗先手の名前")).toBeTruthy();
    expect(screen.queryByLabelText("☖後手の名前")).toBeNull();
    choose("game-start-white", "人");
    expect(screen.queryByLabelText("☖後手の名前")).toBeTruthy();
  });

  test("先後を入れ替えると、対局者と名前が入れ替わる（AC-P6）", () => {
    render(<GameStartModal />);
    fireEvent.change(screen.getByLabelText("☗先手の名前"), { target: { value: "研究" } });
    fireEvent.click(screen.getByRole("button", { name: "先後を入れ替える" }));
    expect(selected("game-start-black")).toContain("YaneuraOu V9.00 対局用");
    expect(selected("game-start-white")).toContain("人");
    expect(screen.getByLabelText<HTMLInputElement>("☖後手の名前").value).toBe("研究");
  });

  test("人の名前に全角で43文字を入れると、その対局者の下に断りが出て押せない（AC-P43）", () => {
    render(<GameStartModal />);
    fireEvent.change(screen.getByLabelText("☗先手の名前"), {
      target: { value: "あ".repeat(43) },
    });
    expect(screen.getByText("名前が長すぎます（全角で42文字まで）")).toBeTruthy();
    expect(startButton().disabled).toBe(true);
    expect(describedText(screen.getByLabelText("☗先手の名前"))).toBe(
      "名前が長すぎます（全角で42文字まで）",
    );
  });

  test("後手の名前が長すぎても押せない（AC-P43）", () => {
    render(<GameStartModal />);
    choose("game-start-white", "人");
    fireEvent.change(screen.getByLabelText("☖後手の名前"), {
      target: { value: "あ".repeat(43) },
    });
    expect(startButton().disabled).toBe(true);
  });

  test("開いている間にプリセットが消えると、その対局者に断りが出て押せない", () => {
    const { rerender } = render(<GameStartModal />);
    env.presets = [];
    rerender(<GameStartModal />);
    expect(selected("game-start-white")).toContain("YaneuraOu V9.00 対局用（使えません）");
    expect(screen.getByText(/このプリセットは削除されたか/)).toBeTruthy();
    expect(startButton().disabled).toBe(true);
  });
});

describe("持ち時間", () => {
  test("チップを押すと値がまとめて入って選ばれ、欄を変えると選択が外れる（AC-P7）", () => {
    render(<GameStartModal />);
    const chip = screen.getByRole("button", { name: "10分＋秒読み30秒" });
    fireEvent.click(chip);
    expect(number("持ち時間（時間）").value).toBe("0");
    expect(number("持ち時間（分）").value).toBe("10");
    expect(number("秒読み（秒）").value).toBe("30");
    expect(number("加算（秒）").value).toBe("0");
    expect(chip.getAttribute("aria-pressed")).toBe("true");

    type("持ち時間（分）", "11");
    expect(chip.getAttribute("aria-pressed")).toBe("false");
  });

  test("秒読みと加算は排他。片方に入れるともう片方が 0 になる（AC-P7）", () => {
    render(<GameStartModal />);
    type("加算（秒）", "5");
    expect(number("秒読み（秒）").value).toBe("0");
    type("秒読み（秒）", "10");
    expect(number("加算（秒）").value).toBe("0");
  });

  test("増減のボタンで1ずつ動く", () => {
    render(<GameStartModal />);
    fireEvent.click(screen.getByRole("button", { name: "持ち時間（分）を1増やす" }));
    expect(number("持ち時間（分）").value).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "持ち時間（分）を1減らす" }));
    expect(number("持ち時間（分）").value).toBe("0");
  });

  test("全部 0 にすると断りが出て押せない（AC-P8）", () => {
    render(<GameStartModal />);
    type("秒読み（秒）", "0");
    expect(screen.getByText("持ち時間・秒読み・加算のいずれかを入力してください")).toBeTruthy();
    expect(startButton().disabled).toBe(true);
    expect(describedText(number("秒読み（秒）"))).toBe(
      "持ち時間・秒読み・加算のいずれかを入力してください",
    );
  });

  test("23時間59分に秒読み 86401 秒で断りが出て押せない。分の欄には 60 以上を入れられない（AC-P8）", () => {
    render(<GameStartModal />);
    type("持ち時間（時間）", "23");
    type("持ち時間（分）", "59");
    type("秒読み（秒）", "86401");
    expect(screen.getByText("持ち時間・秒読み・加算は、それぞれ24時間までです")).toBeTruthy();
    expect(startButton().disabled).toBe(true);

    type("持ち時間（分）", "60");
    expect(number("持ち時間（分）").value).toBe("59");
  });
});

describe("記録先", () => {
  test("開いている間に選んだフォルダが消えると、断りが出て押せない（AC-P10）", () => {
    const { rerender } = render(<GameStartModal />);
    choose("game-start-folder", "/研究");
    env.tree = dir("/w");
    rerender(<GameStartModal />);
    expect(
      screen.getByText("このフォルダはありません。ほかのフォルダを選択してください"),
    ).toBeTruthy();
    expect(startButton().disabled).toBe(true);
  });

  test("作る名前の見本は時刻を字のまま出し、対局者の名前と形式を変えるとその場で変わる。形式は3つ（AC-P13）", () => {
    render(<GameStartModal />);
    expect(screen.getByText("年月日_時刻 vs YaneuraOu V9.00 対局用.kif")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("☗先手の名前"), { target: { value: "研究" } });
    choose("game-start-format", "csa");
    expect(screen.getByText("年月日_時刻 研究 vs YaneuraOu V9.00 対局用.csa")).toBeTruthy();

    fireEvent.click(document.getElementById("game-start-format")!);
    const formats = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(formats.map((option) => option.textContent)).toEqual(["kif", "csa", "jkf"]);
  });
});

describe("帯", () => {
  test("対局中は danger の帯が出て押せない（AC-P11）", () => {
    env.view = { kind: "live" } as GameSessionView;
    render(<GameStartModal />);
    expect(screen.getByText("対局中です")).toBeTruthy();
    expect(startButton().disabled).toBe(true);
  });

  test("終局した後でエンジンを止めている間は、止めている帯が出て押せない（AC-P11）", () => {
    env.view = { kind: "over", engineClosed: false, closeFailure: null } as GameSessionView;
    render(<GameStartModal />);
    expect(screen.getByText("前の対局のエンジンを終了しています")).toBeTruthy();
    expect(startButton().disabled).toBe(true);
  });

  test("検討が動いていてエンジンの対局者があれば warn の帯が出る。押せる（AC-P12）", () => {
    env.analyzing = true;
    render(<GameStartModal />);
    expect(screen.getByText("検討のエンジンが動いています")).toBeTruthy();
    expect(startButton().disabled).toBe(false);
  });

  test("検討が動いていても、人どうしの対局なら帯を出さない（AC-P12）", () => {
    env.analyzing = true;
    render(<GameStartModal />);
    choose("game-start-white", "人");
    expect(screen.queryByText("検討のエンジンが動いています")).toBeNull();
  });

  test("前の対局のエンジンを終了できていなければ、押すともう一度終了してから始める", async () => {
    env.view = { kind: "over", engineClosed: false, closeFailure: "busy" } as GameSessionView;
    render(<GameStartModal />);
    expect(screen.getByText("前の対局のエンジンを終了できていません")).toBeTruthy();
    await start();
    expect(closeSession).toHaveBeenCalledTimes(1);
    expect(env.started).toHaveLength(1);
  });

  test("もう一度終了できなければ始めず、ダイアログに理由を出す", async () => {
    env.view = { kind: "over", engineClosed: false, closeFailure: "busy" } as GameSessionView;
    env.closeResult = async () => Err("still busy");
    render(<GameStartModal />);
    await start();
    expect(env.started).toHaveLength(0);
    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("still busy");
  });
});

describe("押した後", () => {
  test("閉じるのと同じ移動で、ドックの対局のタブを開く", async () => {
    render(<GameStartModal />);
    await start();

    expect(closeModal).toHaveBeenCalledWith({ skipReturn: true, also: { dock: "play" } });
  });

  test("今の局面から始めると、同じ局面を Rust と書き手へ渡し、閉じる", async () => {
    render(<GameStartModal />);
    await start();

    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(env.started).toHaveLength(1);
    const [{ request, target }] = env.started;
    expect(request.settings).toMatchObject({
      black: { kind: "human", name: "" },
      white: { kind: "engine", name: "YaneuraOu V9.00 対局用", enginePath: "/engines/yane" },
      blackTime: { mainMs: 0, byoyomiMs: 30_000, incrementMs: 0 },
      whiteTime: { mainMs: 0, byoyomiMs: 30_000, incrementMs: 0 },
      startSfen: HIRATE_SFEN,
      initialMoves: ["7g7f", "3c3d"],
    });
    expect(target).toEqual({
      folder: "/w/対局",
      format: "kif",
      startsFrom: { jkf: STUDY, cursor: { tesuu: 2, forkPointers: [] } },
    });
  });

  test("選んだ形式を書き手へ渡し、前の対局が無ければ終了を頼まない", async () => {
    render(<GameStartModal />);
    choose("game-start-format", "csa");
    await start();
    expect(env.started[0].target).toMatchObject({ format: "csa" });
    expect(closeSession).not.toHaveBeenCalled();
  });

  test("始めるのを待っている間は、閉じることも、もう一度押すことも、記録先を変えることもできない", async () => {
    env.view = { kind: "over", engineClosed: false, closeFailure: "busy" } as GameSessionView;
    let answer = (_: Awaited<AsyncResult<void>>) => {};
    env.closeResult = () => new Promise((resolve) => (answer = resolve));
    render(<GameStartModal />);
    await start();

    const cancel = screen.getByRole<HTMLButtonElement>("button", { name: "キャンセル" });
    expect([startButton().disabled, cancel.disabled]).toEqual([true, true]);
    expect(screen.getByLabelText<HTMLInputElement>("フォルダ").disabled).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(closeModal).not.toHaveBeenCalled();

    await act(async () => answer(Err("still busy")));
    expect([startButton().disabled, cancel.disabled]).toEqual([false, false]);
    expect(screen.getByRole("alert").textContent).toContain("still busy");

    await start();
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => answer(Ok(undefined)));
    expect(env.started).toHaveLength(1);
  });

  test("Escape とキャンセルで閉じ、外側を押しても閉じない", () => {
    render(<GameStartModal />);
    fireEvent.click(document.querySelector(".modal__overlay")!);
    expect(closeModal).not.toHaveBeenCalled();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(closeModal).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(closeModal).toHaveBeenCalledTimes(2);
  });

  test("始められたら、何も知らせない", async () => {
    render(<GameStartModal />);
    await start();
    expect(env.notified).toEqual([]);
  });

  test("設定を保存できなくても始め、通知で知らせる（F-49）", async () => {
    env.saveResult = async () => Err("disk full");
    render(<GameStartModal />);
    await start();
    expect(env.started).toHaveLength(1);
    expect(env.notified).toEqual([
      {
        presentation: "toast",
        tier: "warning",
        title: "対局の設定を保存できませんでした",
        body: "次に開いたときは前回の値が入りません（disk full）。",
      },
    ]);
  });

  test.each([
    [null, /^(?!.*削除できませんでした)/],
    ["/w/対局/a.kif", /作成した棋譜を削除できませんでした（\/w\/対局\/a\.kif）。$/],
  ])(
    "閉じた後に断られたら、通知で理由と、残った棋譜のパスを知らせる（F-27。%s）",
    async (path, body) => {
      env.later = async () => ({ refusal: "held", undiscardedPath: path });
      render(<GameStartModal />);
      await start();
      expect(env.notified).toEqual([
        {
          presentation: "toast",
          tier: "danger",
          title: "対局を始められませんでした",
          body: expect.stringMatching(body),
        },
      ]);
    },
  );

  test("閉じた後に記録先の棋譜を組めなかったら、通知で知らせる（F-27）", async () => {
    env.later = async () => {
      throw new Error("unreachable cursor");
    };
    render(<GameStartModal />);
    await start();
    expect(env.notified).toMatchObject([
      {
        tier: "danger",
        body: "記録先の棋譜を組めませんでした（Error: unreachable cursor）。棋譜は作成していません。",
      },
    ]);
  });

  test("手合割から始めると、手の無い棋譜と開始局面のカーソルを渡す", async () => {
    render(<GameStartModal />);
    fireEvent.click(radio("手合割"));
    choose("game-start-handicap", "角落ち");
    await start();
    const [{ request, target }] = env.started;
    expect(request.settings.initialMoves).toEqual([]);
    expect(request.settings.startSfen).toBe(
      "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
    );
    expect(target).toMatchObject({
      startsFrom: { jkf: { initial: { preset: "KA" } }, cursor: ROOT_CURSOR },
    });
  });

  test("進行に断られたら始めず、閉じずに理由を出す", async () => {
    env.refusal = "held";
    render(<GameStartModal />);
    await start();
    expect(env.started).toHaveLength(0);
    expect(closeModal).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("対局中です");
  });
});

describe("記憶（AC-P20）", () => {
  test("押した時の値を記憶し、次に開くとその値が入る", async () => {
    render(<GameStartModal />);
    fireEvent.click(radio("手合割"));
    choose("game-start-handicap", "香落ち");
    choose("game-start-black", "YaneuraOu V9.00 対局用");
    choose("game-start-white", "人");
    fireEvent.change(screen.getByLabelText("☖後手の名前"), { target: { value: "研究" } });
    fireEvent.click(screen.getByRole("button", { name: "3分切れ負け" }));
    choose("game-start-folder", "/研究");
    choose("game-start-format", "jkf");
    await start();

    expect(env.saved).toHaveLength(1);
    cleanup();
    env.config = {
      game_start: (env.saved[0] as { game_start: Record<string, unknown> }).game_start,
    };
    render(<GameStartModal />);

    expect(radio("手合割").getAttribute("aria-checked")).toBe("true");
    expect(selected("game-start-handicap")).toContain("香落ち");
    expect(selected("game-start-black")).toContain("YaneuraOu V9.00 対局用");
    expect(screen.getByLabelText<HTMLInputElement>("☖後手の名前").value).toBe("研究");
    expect(number("持ち時間（分）").value).toBe("3");
    expect(selected("game-start-folder")).toContain("/研究");
    expect(selected("game-start-format")).toContain("jkf");
  });

  test("押した時に、記録先を最近使った場所の先頭に足す（AC-F7）", async () => {
    env.config = { save_dir_recent: ["研究", "対局"] };
    render(<GameStartModal />);
    choose("game-start-folder", "/対局");
    await start();

    expect(env.saved[0]).toMatchObject({ save_dir_recent: ["対局", "研究"] });
  });

  test("「選択…」で選んだフォルダが記録先になり、断りは欄の下に出る（AC-F19〜AC-F21）", async () => {
    env.pick.mockResolvedValueOnce({ kind: "chosen", value: "研究" });
    render(<GameStartModal />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "選択…" }));
    });
    expect(env.pick).toHaveBeenCalledWith("対局");
    expect(selected("game-start-folder")).toContain("/研究");

    env.pick.mockResolvedValueOnce({ kind: "refused", message: "外です" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "選択…" }));
    });
    expect(screen.getByRole("alert").textContent).toBe("外です");
    expect(selected("game-start-folder")).toContain("/研究");
  });

  test("ワークスペースを開いていなければ、記録先の欄も「選択…」も押せない（AC-F22）", () => {
    env.tree = null;
    render(<GameStartModal />);
    expect(screen.getByLabelText<HTMLInputElement>("フォルダ").disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "選択…" }).disabled).toBe(true);
  });

  test("記録先の一覧の先頭に、最近使った場所が出る（AC-F8）", () => {
    env.config = { save_dir_recent: ["研究"] };
    render(<GameStartModal />);
    fireEvent.click(screen.getByLabelText("フォルダ"));

    expect(screen.getByRole("group", { name: "最近使った場所" }).textContent).toContain("/研究");
  });

  test("記憶したプリセットが消えていれば人、フォルダが消えていれば 対局", async () => {
    render(<GameStartModal />);
    choose("game-start-folder", "/研究");
    await start();
    cleanup();

    env.config = {
      game_start: (env.saved[0] as { game_start: Record<string, unknown> }).game_start,
    };
    env.presets = [];
    env.tree = dir("/w");
    render(<GameStartModal />);
    expect(selected("game-start-white")).toContain("人");
    expect(selected("game-start-folder")).toContain("/対局");
  });
});
