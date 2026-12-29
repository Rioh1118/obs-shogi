// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { pendingWork } from "@/shared/lib/pendingWork";
import { Err, Ok } from "@/shared/lib/result";
import type { CursorPath } from "@/entities/kifu/model/cursor";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const setCommentsByCursor = vi.fn();
const gameState = { boardSeq: 1 };
let comments: string[] = [];
let hiddenLine: ((line: string) => boolean) | null = null;

const notify = vi.fn();
vi.mock(
  "@/shared/lib/notification/useNotifications",
  async (importOriginal) =>
    ({
      ...(await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>()),
      useNotify: () => ({ notify, dismiss: vi.fn(), dismissByKey: vi.fn() }),
    }) satisfies typeof import("@/shared/lib/notification/useNotifications"),
);

const copied = vi.fn();
vi.mock(
  "@/shared/api/clipboard/copyText",
  () =>
    ({
      copyText: (text: string) => {
        copied(text);
        return Promise.resolve();
      },
    }) satisfies typeof import("@/shared/api/clipboard/copyText"),
);

vi.mock("@/entities/game", () => ({
  useGame: () => ({
    isCurrentBoardSeq: (boardSeq: number) => boardSeq === gameState.boardSeq,
    getCommentsByCursor: () => comments,
    isHiddenCommentLine: (line: string) => hiddenLine?.(line) ?? false,
    setCommentsByCursor: (...a: unknown[]) => setCommentsByCursor(...a),
  }),
}));

function EditorStub({
  initialMarkdown,
  onMarkdownChange,
}: {
  initialMarkdown?: string;
  onMarkdownChange?: (s: string) => void;
}) {
  const [mounted] = useState(initialMarkdown ?? "");
  return (
    <textarea
      data-testid="editor"
      data-mounted-with={mounted}
      defaultValue={mounted}
      onChange={(e) => onMarkdownChange?.(e.target.value)}
    />
  );
}

vi.mock("@/shared/ui/live-markdown-note/LiveMarkdownNote", () => ({
  default: (props: { initialMarkdown?: string; onMarkdownChange?: (s: string) => void }) => (
    <EditorStub {...props} />
  ),
}));

function mountedWith() {
  return screen.getByTestId("editor").getAttribute("data-mounted-with") ?? "";
}

vi.mock("@/shared/ui/floating-note/FloatingNote", () => ({
  default: ({ children, onClose }: { children: React.ReactNode; onClose: () => void }) => (
    <div>
      <button data-testid="close" onClick={onClose}>
        close
      </button>
      {children}
    </div>
  ),
}));

const { default: KifuCommentNote } =
  await import("@/features/kifu-comment-note/ui/KifuCommentNote");
const { useKeybindingReceiver } = await import("@/entities/keybinding");

function KeybindingReceiver() {
  useKeybindingReceiver();
  return null;
}

const CURSOR: CursorPath = {
  tesuu: 5,
  forkPointers: [],
};

function noteAt(cursor: CursorPath, boardSeq = 1) {
  return { cursor, boardSeq, anchorEl: document.body };
}

function open(boardSeq: number) {
  return render(<KifuCommentNote target={noteAt(CURSOR, boardSeq)} onClose={() => {}} />);
}

async function type(text: string) {
  await act(async () => {
    fireEvent.change(screen.getByTestId("editor"), { target: { value: text } });
  });
}

async function typeAndAutosave(text: string) {
  await type(text);
  await act(async () => {
    vi.advanceTimersByTime(1000);
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  gameState.boardSeq = 1;
  comments = [];
  hiddenLine = null;
  setCommentsByCursor.mockResolvedValue(Ok(undefined));
});

describe("盤が出さないコメントの行", () => {
  it("本文に入れない", () => {
    comments = ["*対局 評価値 41", "メモ"];
    hiddenLine = (line) => line.startsWith("*対局");

    open(1);

    expect(mountedWith()).toBe("メモ");
  });

  it("書くときは本文の前へ戻す。開いたまま隠す条件が外れても戻す", async () => {
    comments = ["*対局 評価値 41"];
    hiddenLine = (line) => line.startsWith("*対局");
    const view = open(1);

    hiddenLine = null;
    await act(async () => {
      view.rerender(<KifuCommentNote target={noteAt(CURSOR)} onClose={() => {}} />);
    });
    await typeAndAutosave("メモ");

    expect(setCommentsByCursor).toHaveBeenLastCalledWith(CURSOR, ["*対局 評価値 41", "メモ"]);
  });
});

describe("付箋を閉じるキー", () => {
  it("本文の中で Ctrl+Enter を押すと、書いた本文を保存してから閉じる", async () => {
    const onClose = vi.fn();
    render(<KeybindingReceiver />);
    render(<KifuCommentNote target={noteAt(CURSOR)} onClose={onClose} />);
    await type("メモ");

    await act(async () => {
      fireEvent.keyDown(screen.getByTestId("editor"), {
        key: "Enter",
        code: "Enter",
        ctrlKey: true,
      });
    });

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("修飾キーの無い Enter と Alt+Enter では閉じない", async () => {
    const onClose = vi.fn();
    render(<KeybindingReceiver />);
    render(<KifuCommentNote target={noteAt(CURSOR)} onClose={onClose} />);

    await act(async () => {
      fireEvent.keyDown(screen.getByTestId("editor"), { key: "Enter", code: "Enter" });
      fireEvent.keyDown(screen.getByTestId("editor"), {
        key: "Enter",
        code: "Enter",
        altKey: true,
      });
    });

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("保存の失敗", () => {
  it("失敗したら「保存済み」を出さず、理由を出す", async () => {
    setCommentsByCursor.mockResolvedValue(Err("Permission denied (os error 13)"));
    open(1);

    await typeAndAutosave("メモ");

    expect(screen.queryByText("保存済み")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("保存できませんでした");
    expect(screen.getByRole("alert").textContent).toContain("Permission denied");
  });

  it("失敗したあと、何も書き足さずに閉じても保存をやり直す", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    open(1);

    await typeAndAutosave("メモ");
    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);

    setCommentsByCursor.mockResolvedValue(Ok(undefined));
    await act(async () => {
      screen.getByTestId("close").click();
    });

    expect(setCommentsByCursor).toHaveBeenCalledTimes(2);
    expect(setCommentsByCursor.mock.calls[1][1]).toEqual(["メモ"]);
  });

  it("メモリの棋譜が動いても、書けていない下書きを「保存済み」の側へ寄せない", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    const view = open(1);

    await typeAndAutosave("メモ");

    comments = ["メモ"];
    await act(async () => {
      view.rerender(<KifuCommentNote target={noteAt(CURSOR)} onClose={() => {}} />);
    });

    setCommentsByCursor.mockResolvedValue(Ok(undefined));
    await act(async () => {
      screen.getByTestId("close").click();
    });

    expect(setCommentsByCursor).toHaveBeenCalledTimes(2);
  });

  it("失敗しても下書きは捨てない。書き足した全文で保存し直す", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    open(1);

    await typeAndAutosave("メモ");
    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);

    setCommentsByCursor.mockResolvedValue(Ok(undefined));
    await typeAndAutosave("メモを書き足した");

    expect(setCommentsByCursor).toHaveBeenCalledTimes(2);
    expect(setCommentsByCursor.mock.calls[1][1]).toEqual(["メモを書き足した"]);
  });

  it("成功したら「保存済み」を出す", async () => {
    open(1);
    await typeAndAutosave("メモ");

    expect(screen.getByText("保存済み")).toBeTruthy();
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
  });
});

describe("自動の保存", () => {
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

  it("入力が続いている間は書かず、止まってから、最後の本文を1回だけ書く", async () => {
    open(1);
    await type("メ");
    await wait(600);
    await type("メモ");
    await wait(600);
    expect(setCommentsByCursor).not.toHaveBeenCalled();

    await wait(600);

    expect(setCommentsByCursor.mock.calls.map((call) => call[1])).toEqual([["メモ"]]);
  });

  it("失敗した後は、書き足すまで保存し直さない", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    open(1);
    await type("メモ");

    await wait(10_000);

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
  });

  it("閉じる操作の保存が失敗した後に、自動で保存し直さない", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    open(1);
    await type("メモ");
    await act(async () => {
      screen.getByTestId("close").click();
    });

    await wait(10_000);

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
  });

  it("「保存済み」は、最後の保存から数えて消す", async () => {
    setCommentsByCursor.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(Ok(undefined)), 50)),
    );
    open(1);
    await type("メモ");
    await wait(900);
    await wait(50);
    expect(screen.getByText("保存済み")).toBeTruthy();

    await type("メモを足す");
    await wait(900);
    await wait(50);
    await wait(1100);
    expect(screen.getByText("保存済み")).toBeTruthy();

    await wait(200);
    expect(screen.queryByText("保存済み")).toBeNull();
  });

  it("保存の間に入力した本文は、保存済みとして扱わない", async () => {
    let finish!: () => void;
    setCommentsByCursor.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve(Ok(undefined)))),
    );
    open(1);
    await type("あ");
    await wait(900);
    expect(screen.getByText("保存中")).toBeTruthy();
    await type("あい");

    await act(async () => finish());

    expect(pendingWork().unsavedInputs).toEqual(["コメントの書きかけ"]);
  });
});

describe("開いた棋譜との突き合わせ", () => {
  it("棋譜が差し替わったあとは書かない", async () => {
    open(1);
    gameState.boardSeq = 2;

    await typeAndAutosave("A のメモ");

    expect(setCommentsByCursor).not.toHaveBeenCalled();
  });

  it("同じ棋譜なら書く", async () => {
    open(1);
    await typeAndAutosave("A のメモ");

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
    expect(setCommentsByCursor.mock.calls[0][1]).toEqual(["A のメモ"]);
  });
});

describe("対象の手が入れ替わるとき", () => {
  const OTHER: CursorPath = {
    tesuu: 7,
    forkPointers: [],
  };

  function show(
    view: ReturnType<typeof open>,
    props: { cursor?: CursorPath; onClose?: () => void },
  ) {
    return act(async () => {
      view.rerender(
        <KifuCommentNote
          target={noteAt(props.cursor ?? CURSOR)}
          onClose={props.onClose ?? (() => {})}
        />,
      );
    });
  }

  it("別の手のコメントへ移る前に、出ていく手へ書く", async () => {
    const view = open(1);
    await type("5手目のメモ");

    await act(async () => {
      view.rerender(<KifuCommentNote target={noteAt(OTHER)} onClose={() => {}} />);
    });

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
    expect(setCommentsByCursor.mock.calls[0][0]).toBe(CURSOR);
    expect(setCommentsByCursor.mock.calls[0][1]).toEqual(["5手目のメモ"]);
  });

  it("閉じる手続きを通らずに閉じられても、出ていく手へ書く", async () => {
    const view = open(1);
    await type("メモ");

    await act(async () => {
      view.rerender(<KifuCommentNote target={null} onClose={() => {}} />);
    });

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
    expect(setCommentsByCursor.mock.calls[0][1]).toEqual(["メモ"]);
  });

  it("出ていく手の失敗を、移った先の手に出さない", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom-A"));
    const view = open(1);
    await type("5手目のメモ");

    await show(view, { cursor: OTHER });

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toBe("");
  });

  it("別の手の失敗が残っていても、この手の初回の失敗ではノートを閉じない", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    const onClose = vi.fn();
    const view = open(1);
    await type("5手目のメモ");

    await show(view, { cursor: OTHER, onClose });
    await type("7手目のメモ");

    await act(async () => {
      screen.getByTestId("close").click();
    });

    expect(onClose).not.toHaveBeenCalled();
  });

  it("同じ失敗が2回続いたら、ノートは閉じる", async () => {
    setCommentsByCursor.mockResolvedValue(Err("Permission denied (os error 13)"));
    const onClose = vi.fn();
    const view = open(1);
    await show(view, { onClose });
    await type("メモ");

    await act(async () => {
      screen.getByTestId("close").click();
    });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      screen.getByTestId("close").click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("一度書けた後の失敗は、また初めての失敗として数える", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    const onClose = vi.fn();
    const view = open(1);
    await show(view, { onClose });
    await typeAndAutosave("メモ");

    setCommentsByCursor.mockResolvedValue(Ok(undefined));
    await typeAndAutosave("メモを足す");
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    await type("メモを更に足す");

    await act(async () => {
      screen.getByTestId("close").click();
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("宛先が切り替わっていても、初めての失敗ではノートを閉じない", async () => {
    const onClose = vi.fn();
    const view = open(1);
    await show(view, { onClose });
    gameState.boardSeq = 2;
    await type("メモ");

    await act(async () => {
      screen.getByTestId("close").click();
    });

    expect(setCommentsByCursor).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("棋譜が切り替わった");
  });

  it("移った先のエディタを、前の手の本文で組まない", async () => {
    const view = open(1);
    await type("5手目のメモ");

    await show(view, { cursor: OTHER });

    expect(mountedWith()).toBe("");
  });

  it("保存中に来た自動保存を捨てず、前の保存が終わってから書く", async () => {
    let release: ((v: unknown) => void) | null = null;
    setCommentsByCursor.mockImplementationOnce(
      () => new Promise((r) => (release = () => r(Ok(undefined)))),
    );

    open(1);
    await typeAndAutosave("あ");
    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);

    setCommentsByCursor.mockResolvedValue(Ok(undefined));
    await typeAndAutosave("あい");

    await act(async () => {
      release?.(null);
    });

    const written = setCommentsByCursor.mock.calls.map((c) => c[1]);
    expect(written).toContainEqual(["あい"]);
  });
});

describe("走っている保存の対象の手を組み直したとき", () => {
  const OTHER: CursorPath = {
    tesuu: 7,
    forkPointers: [],
  };

  function show(view: ReturnType<typeof open>, props: { cursor?: CursorPath } = {}) {
    return act(async () => {
      view.rerender(<KifuCommentNote target={noteAt(props.cursor ?? CURSOR)} onClose={() => {}} />);
    });
  }

  function holdFirstFailure(error: string) {
    let release!: () => void;
    const held = new Promise((r) => {
      release = () => r(Err(error));
    });
    setCommentsByCursor.mockImplementation(() =>
      setCommentsByCursor.mock.calls.length === 1 ? held : Promise.resolve(Err(error)),
    );
    return async () => {
      await act(async () => {
        release();
        await held;
      });
    };
  }

  it("走っている保存の対象の手へ戻ってから失敗が返ったら、閉じるときにもう一度書きに行く", async () => {
    const fail = holdFirstFailure("boom");
    const view = open(1);

    await typeAndAutosave("消えては困るメモ");
    comments = ["消えては困るメモ"];
    await show(view, { cursor: OTHER });
    await show(view, {});

    await fail();
    const before = setCommentsByCursor.mock.calls.length;

    await act(async () => {
      screen.getByTestId("close").click();
    });

    const calls = setCommentsByCursor.mock.calls;
    expect(calls.length).toBeGreaterThan(before);
    expect(calls[calls.length - 1][1]).toEqual(["消えては困るメモ"]);
  });
});

describe("書きかけを保存できずにノートが外れたとき", () => {
  function reopen(view: ReturnType<typeof open>) {
    gameState.boardSeq = 2;
    return act(async () => {
      view.rerender(<KifuCommentNote target={null} onClose={() => {}} />);
    });
  }

  async function copyFromNotice() {
    const request = notify.mock.calls[0][0] as { actions: { run: () => Promise<void> }[] };
    await act(async () => {
      await request.actions[0].run();
    });
  }

  it("同じ棋譜を開き直したら、書かずに、本文をコピーできる通知を出す", async () => {
    const view = open(1);
    await type("5手目のメモ");

    await reopen(view);

    expect(setCommentsByCursor).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({
      tier: "danger",
      presentation: "toast",
      title: "書きかけのコメントを保存できませんでした",
      body: expect.stringContaining("5手目"),
    });
    await copyFromNotice();
    expect(copied).toHaveBeenCalledWith("5手目のメモ");
  });

  it("出ていく手への書き込みが失敗したら、通知を出す", async () => {
    setCommentsByCursor.mockResolvedValue(Err("Permission denied (os error 13)"));
    const view = open(1);
    await type("5手目のメモ");

    await act(async () => {
      view.rerender(
        <KifuCommentNote target={noteAt({ tesuu: 7, forkPointers: [] })} onClose={() => {}} />,
      );
    });

    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("出ていく手へ書けたら、通知を出さない", async () => {
    const view = open(1);
    await type("5手目のメモ");

    await act(async () => {
      view.rerender(<KifuCommentNote target={null} onClose={() => {}} />);
    });

    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it("前に同じ本文を書けていても、その後の書き込みが失敗したら、通知を出す", async () => {
    const show = (target: ReturnType<typeof noteAt> | null) =>
      act(async () => view.rerender(<KifuCommentNote target={target} onClose={() => {}} />));
    const view = open(1);
    await type("メモ");
    await show(null);
    expect(notify).not.toHaveBeenCalled();

    setCommentsByCursor.mockResolvedValue(Err("boom"));
    await show(noteAt(CURSOR));
    await type("メモ");
    await show(null);

    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("書きかけが無ければ、開き直しても通知を出さない", async () => {
    comments = ["保存済みの本文"];
    const view = open(1);

    await reopen(view);

    expect(notify).not.toHaveBeenCalled();
  });

  it("失敗を見せたうえでノートを閉じたら、通知を重ねない", async () => {
    setCommentsByCursor.mockResolvedValue(Err("Permission denied (os error 13)"));
    const onClose = vi.fn();
    const view = render(<KifuCommentNote target={noteAt(CURSOR)} onClose={onClose} />);
    await type("メモ");
    await act(async () => {
      screen.getByTestId("close").click();
    });
    await act(async () => {
      screen.getByTestId("close").click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      view.rerender(<KifuCommentNote target={null} onClose={onClose} />);
    });

    expect(notify).not.toHaveBeenCalled();
  });
});

describe("閉じる操作の結果", () => {
  function NoteInList() {
    const [target, setTarget] = useState<ReturnType<typeof noteAt> | null>(noteAt(CURSOR));
    return <KifuCommentNote target={target} onClose={() => setTarget(null)} />;
  }

  it("失敗を見せた後に閉じたら、破棄した本文を、もう一度書かず、通知もしない", async () => {
    setCommentsByCursor.mockResolvedValue(Err("boom"));
    render(<NoteInList />);
    await type("メモ");
    for (let i = 0; i < 2; i += 1) {
      await act(async () => {
        screen.getByTestId("close").click();
      });
    }

    expect(screen.queryByTestId("editor")).toBeNull();
    expect(setCommentsByCursor).toHaveBeenCalledTimes(2);
    expect(notify).not.toHaveBeenCalled();
  });

  it("保存を待つ間に別の手の付箋へ移ったら、移った先の付箋を閉じない", async () => {
    let finish!: () => void;
    setCommentsByCursor.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve(Ok(undefined)))),
    );
    const onClose = vi.fn();
    const view = render(<KifuCommentNote target={noteAt(CURSOR)} onClose={onClose} />);
    await type("メモ");
    await act(async () => {
      screen.getByTestId("close").click();
    });
    const other = noteAt({ tesuu: 7, forkPointers: [] });
    await act(async () => view.rerender(<KifuCommentNote target={other} onClose={onClose} />));

    await act(async () => finish());

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("ウィンドウを閉じる前の確認", () => {
  it("書きかけがある間だけ、名前を届ける", async () => {
    open(1);
    expect(pendingWork().unsavedInputs).toEqual([]);

    await typeAndAutosave("メモ");
    expect(setCommentsByCursor).toHaveBeenCalledTimes(1);
    expect(pendingWork().unsavedInputs).toEqual([]);

    await type("メモの続き");
    expect(pendingWork().unsavedInputs).toEqual(["コメントの書きかけ"]);
  });
});
