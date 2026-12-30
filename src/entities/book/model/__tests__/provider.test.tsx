// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Err, Ok, type Result } from "@/shared/lib/result";
import type { BookError, BookInfo, BookLine, BookMove } from "@/shared/api/wire.gen";
import type { BookContextType, BookViewState } from "@/entities/book/model/types";
import { BookProvider } from "@/entities/book/model/provider";
import { useBook } from "@/entities/book/model/useBook";

function deferred<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

const info = (handle: number, path: string): BookInfo => ({
  handle,
  path,
  format: "yaneuraouDb",
  positionCount: 1,
  droppedFields: 0,
});

const move = (usi: string): BookMove => ({
  usiMove: usi,
  ponder: null,
  value: null,
  depth: null,
  count: null,
});

const line = (usi: string, plies: number): BookLine => ({
  usiMove: usi,
  plies,
  stopped: "outOfBook",
});

const failure = (code: BookError["code"]): BookError => ({
  code,
  message: `${code} のテスト`,
  path: null,
});

type LookupResult = Result<BookMove[], BookError>;
type WalkResult = Result<BookLine[], BookError>;

const lookups = new Map<string, ReturnType<typeof deferred<LookupResult>>>();
const walks = new Map<string, ReturnType<typeof deferred<WalkResult>>>();
const closed: number[] = [];
let orphans: BookInfo[] = [];
let listFails: BookError | null = null;
let nextHandle = 0;
let openFails: BookError | null = null;
let openHold: ReturnType<typeof deferred<Result<BookInfo, BookError>>> | null = null;

function pending<T>(store: Map<string, ReturnType<typeof deferred<T>>>, key: string) {
  const found = store.get(key);
  if (found) return found;
  const fresh = deferred<T>();
  store.set(key, fresh);
  return fresh;
}

const at = (handle: number, sfen: string) => `${handle}:${sfen}`;

vi.mock("@/entities/book/api/commands", () => ({
  openBookFile: (path: string) => {
    if (openHold) return openHold.promise;
    return Promise.resolve(openFails ? Err(openFails) : Ok(info(++nextHandle, path)));
  },
  lookupBookMoves: (handle: number, sfen: string) =>
    pending<LookupResult>(lookups, at(handle, sfen)).promise,
  walkBookLines: (handle: number, sfen: string) =>
    pending<WalkResult>(walks, at(handle, sfen)).promise,
  closeBook: (handle: number) => {
    closed.push(handle);
    return Promise.resolve(Ok(undefined));
  },
  listBooks: () => Promise.resolve(listFails ? Err(listFails) : Ok(orphans)),
}));

let seen: BookContextType | null = null;

function Probe() {
  seen = useBook();
  return null;
}

function mount(sfen: string | null) {
  return render(
    <BookProvider currentSfen={sfen}>
      <Probe />
    </BookProvider>,
  );
}

function at_(sfen: string | null) {
  return (
    <BookProvider currentSfen={sfen}>
      <Probe />
    </BookProvider>
  );
}

async function openAt(sfen: string, path = "/books/a.db") {
  const view = mount(sfen);
  await act(async () => {
    await seen!.openBook(path);
  });
  return { view, handle: nextHandle };
}

function rowMoves(view: BookViewState): string[] {
  return view.kind === "rows" ? view.rows.map((r) => r.move.usiMove) : [];
}

beforeEach(() => {
  lookups.clear();
  walks.clear();
  closed.length = 0;
  orphans = [];
  nextHandle = 0;
  openFails = null;
  openHold = null;
  seen = null;
});

afterEach(() => cleanup());

describe("定跡の provider", () => {
  it("定跡を開くまでは何も引かない", async () => {
    mount("sfen-a");
    await act(async () => {});

    expect(lookups.size).toBe(0);
    expect(seen!.info).toBeNull();
    expect(seen!.view.kind).toBe("closed");
  });

  it("開いた局面の候補手を、辿る前に出す", async () => {
    const { handle } = await openAt("sfen-a");

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });

    expect(rowMoves(seen!.view)).toEqual(["7g7f"]);
    expect(seen!.view.kind === "rows" && seen!.view.rows[0].line.state).toBe("pending");
  });

  it("辿り終えると「この先」だけが埋まる", async () => {
    const { handle } = await openAt("sfen-a");
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });
    await act(async () => {
      pending<WalkResult>(walks, at(handle, "sfen-a")).settle(Ok([line("7g7f", 9)]));
    });

    const row = seen!.view.kind === "rows" ? seen!.view.rows[0] : null;
    expect(row?.line).toEqual({ state: "walked", line: line("7g7f", 9) });
  });

  it("辿るのに失敗しても行は残り、列は「まだ」に見えない", async () => {
    const { handle } = await openAt("sfen-a");
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });
    await act(async () => {
      pending<WalkResult>(walks, at(handle, "sfen-a")).settle(Err(failure("io")));
    });

    expect(rowMoves(seen!.view)).toEqual(["7g7f"]);
    expect(seen!.view.kind === "rows" && seen!.view.rows[0].line.state).toBe("failed");
    expect(seen!.failure?.error.code).toBe("io");
  });

  it("引くのに失敗した局面は、載っていないのと別の状態になる", async () => {
    const { handle } = await openAt("sfen-a");

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Err(failure("invalid_sfen")));
    });

    expect(seen!.view.kind).toBe("unavailable");
    expect(seen!.failure?.error.code).toBe("invalid_sfen");
  });

  it("引けて空なら、載っていないと言う", async () => {
    const { handle } = await openAt("sfen-a");

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([]));
    });

    expect(seen!.view.kind).toBe("absent");
    expect(walks.size).toBe(0);
  });

  it("局面が動くと、前の局面の失敗を消す", async () => {
    const { view, handle } = await openAt("sfen-a");
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Err(failure("io")));
    });
    expect(seen!.failure?.error.code).toBe("io");

    await act(async () => {
      view.rerender(at_("sfen-b"));
    });

    expect(seen!.failure).toBeNull();
  });

  it("開き始めると、前の失敗を消す", async () => {
    mount("sfen-a");
    await act(async () => {
      seen!.reportError(failure("unknown"));
    });
    openHold = deferred<Result<BookInfo, BookError>>();

    await act(async () => {
      void seen!.openBook("/books/big.db");
    });

    expect(seen!.failure).toBeNull();
  });

  it("閉じると失敗も消す", async () => {
    mount("sfen-a");
    await act(async () => {
      seen!.reportError(failure("unknown"));
    });

    act(() => {
      seen!.close();
    });

    expect(seen!.failure).toBeNull();
  });

  it("unmount されたら、開いていた定跡を閉じる", async () => {
    const { view, handle } = await openAt("sfen-a");

    view.unmount();

    expect(closed).toContain(handle);
  });

  it("局面が動いた後に届いた引きは捨てる", async () => {
    const { view, handle } = await openAt("sfen-a");

    view.rerender(at_("sfen-b"));

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });

    expect(seen!.view.kind).toBe("looking");

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-b")).settle(Ok([move("2g2f")]));
    });

    expect(rowMoves(seen!.view)).toEqual(["2g2f"]);
  });

  it("先に届いた新しい結果を、遅れて届いた古い結果が上書きしない", async () => {
    const { view, handle } = await openAt("sfen-a");

    view.rerender(at_("sfen-b"));

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-b")).settle(Ok([move("2g2f")]));
    });
    expect(rowMoves(seen!.view)).toEqual(["2g2f"]);

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });

    expect(rowMoves(seen!.view)).toEqual(["2g2f"]);
  });

  it("開き直した直後に、前の定跡から引いた行が出ない", async () => {
    const first = await openAt("sfen-a");

    await act(async () => {
      pending<LookupResult>(lookups, at(first.handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });
    expect(rowMoves(seen!.view)).toEqual(["7g7f"]);

    await act(async () => {
      await seen!.openBook("/books/b.db");
    });

    expect(rowMoves(seen!.view)).toEqual([]);
    expect(seen!.view.kind).toBe("looking");
  });

  it("差し替えの隙間に届いた、前の定跡の行を書かない", async () => {
    const first = await openAt("sfen-a");

    openHold = deferred<Result<BookInfo, BookError>>();
    await act(async () => {
      const opening = seen!.openBook("/books/b.db");
      openHold!.settle(Ok(info(++nextHandle, "/books/b.db")));
      pending<LookupResult>(lookups, at(first.handle, "sfen-a")).settle(Ok([move("7g7f")]));
      await opening;
    });

    expect(rowMoves(seen!.view)).toEqual([]);
  });

  it("古いハンドルの失敗が、開き直したばかりの定跡を落とさない", async () => {
    const first = await openAt("sfen-a");

    openHold = deferred<Result<BookInfo, BookError>>();
    await act(async () => {
      const opening = seen!.openBook("/books/b.db");
      openHold!.settle(Ok(info(++nextHandle, "/books/b.db")));
      pending<LookupResult>(lookups, at(first.handle, "sfen-a")).settle(
        Err(failure("invalid_handle")),
      );
      await opening;
    });

    expect(seen!.info?.path).toBe("/books/b.db");
    expect(seen!.view.kind).not.toBe("closed");
    expect(seen!.failure).toBeNull();
  });

  it("局面が動くと、前の局面の行は残さずに引き直す", async () => {
    const { view, handle } = await openAt("sfen-a");
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });
    expect(seen!.view.kind).toBe("rows");

    view.rerender(at_("sfen-b"));
    await act(async () => {});

    expect(seen!.view.kind).toBe("looking");
  });

  it("定跡が入った瞬間から、引いている最中として出る", async () => {
    const frames: string[] = [];
    function Recorder() {
      frames.push(useBook().view.kind);
      return null;
    }

    render(
      <BookProvider currentSfen="sfen-a">
        <Probe />
        <Recorder />
      </BookProvider>,
    );
    await act(async () => {
      await seen!.openBook("/books/a.db");
    });

    expect(frames).not.toContain("absent");
    expect(frames).toContain("looking");
  });

  it("開いている最中は、開こうとしているパスを出す", async () => {
    mount("sfen-a");
    openHold = deferred<Result<BookInfo, BookError>>();

    let opening!: Promise<unknown>;
    await act(async () => {
      opening = seen!.openBook("/books/big.db");
    });

    expect(seen!.view).toEqual({ kind: "opening", path: "/books/big.db" });

    await act(async () => {
      openHold!.settle(Ok(info(++nextHandle, "/books/big.db")));
      await opening;
    });

    expect(seen!.view.kind).not.toBe("opening");
  });

  it("開いている途中に閉じたら、返ってきた定跡を捨てて閉じる", async () => {
    mount("sfen-a");
    openHold = deferred<Result<BookInfo, BookError>>();

    let opening!: Promise<unknown>;
    await act(async () => {
      opening = seen!.openBook("/books/big.db");
    });

    await act(async () => {
      seen!.close();
    });

    await act(async () => {
      openHold!.settle(Ok(info(++nextHandle, "/books/big.db")));
      await opening;
    });

    expect(seen!.info).toBeNull();
    expect(seen!.view.kind).toBe("closed");
    expect(closed).toContain(nextHandle);
  });

  it("開いている途中で unmount されたら、返ってきた定跡を閉じる", async () => {
    const hold = deferred<Result<BookInfo, BookError>>();
    openHold = hold;
    const view = mount("sfen-a");
    await act(async () => {});

    let opening!: ReturnType<BookContextType["openBook"]>;
    act(() => {
      opening = seen!.openBook("/books/slow.db");
    });

    view.unmount();
    await act(async () => {
      hold.settle(Ok(info(9, "/books/slow.db")));
      expect(await opening).toEqual(Ok(null));
    });

    expect(closed).toContain(9);
  });

  it("開き直しで、前の定跡を2度閉じない", async () => {
    const first = await openAt("sfen-a");
    await act(async () => {
      await seen!.openBook("/books/b.db");
    });
    await act(async () => {
      await seen!.openBook("/books/c.db");
    });

    expect(closed.filter((handle) => handle === first.handle)).toHaveLength(1);
  });

  it("開けなかったら、定跡を開いていない状態に留まる", async () => {
    openFails = failure("unsupported_format");
    mount("sfen-a");

    await act(async () => {
      await seen!.openBook("/books/a.bin");
    });

    expect(seen!.info).toBeNull();
    expect(seen!.view.kind).toBe("closed");
    expect(seen!.failure?.error.code).toBe("unsupported_format");
    expect(lookups.size).toBe(0);
  });

  it("開き直すと、前の定跡を閉じる", async () => {
    const { handle } = await openAt("sfen-a");
    await act(async () => {
      await seen!.openBook("/books/b.db");
    });

    expect(closed).toContain(handle);
  });

  it("閉じると行も消える", async () => {
    const { handle } = await openAt("sfen-a");
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });

    await act(async () => {
      seen!.close();
    });

    expect(seen!.info).toBeNull();
    expect(seen!.view.kind).toBe("closed");
  });

  it("起動時に、前の版が残したハンドルを閉じる", async () => {
    orphans = [info(7, "/books/orphan.db"), info(8, "/books/orphan2.db")];

    mount(null);
    await act(async () => {});

    expect(closed).toEqual([7, 8]);
  });

  it("残りを拾えなくても、開くのは止めない", async () => {
    listFails = failure("io");

    mount("sfen-a");
    await act(async () => {});
    await act(async () => {
      expect((await seen!.openBook("/books/a.db")).success).toBe(true);
    });

    expect(seen!.info?.path).toBe("/books/a.db");
    expect(closed).toEqual([]);
    listFails = null;
  });

  it("棋譜が盤から降りると、引く先が無いことを言う", async () => {
    const { view, handle } = await openAt("sfen-a");
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });

    view.rerender(at_(null));
    await act(async () => {});

    expect(seen!.view.kind).toBe("noPosition");
  });

  it("閉じられたハンドルだと、定跡を開いていない画面へ戻る", async () => {
    const { handle } = await openAt("sfen-a");

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Err(failure("invalid_handle")));
    });

    expect(seen!.info).toBeNull();
    expect(seen!.view.kind).toBe("closed");
    expect(seen!.failure?.error.code).toBe("invalid_handle");
  });

  describe("遅れて届いた結果", () => {
    it("検索している途中に閉じると、後で届いた結果を表示しない", async () => {
      const { handle } = await openAt("sfen-a");
      act(() => seen!.close());

      await act(async () => {
        pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
      });

      expect(seen!.view.kind).toBe("closed");
      expect(walks.size).toBe(0);
    });

    it("検索している途中に盤の局面がなくなると、後で届いた結果を表示しない", async () => {
      const { view, handle } = await openAt("sfen-a");
      view.rerender(at_(null));

      await act(async () => {
        pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Err(failure("io")));
      });

      expect(seen!.view.kind).toBe("noPosition");
      expect(seen!.failure).toBeNull();
    });

    it.each([
      ["成功", Ok([line("7g7f", 9)])],
      ["失敗", Err(failure("io"))],
    ])("局面が変わった後に届いた、たどった結果（%s）を破棄する", async (_, walked) => {
      const { view, handle } = await openAt("sfen-a");
      await act(async () => {
        pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
      });
      view.rerender(at_("sfen-b"));
      await act(async () => {
        pending<LookupResult>(lookups, at(handle, "sfen-b")).settle(Ok([]));
      });

      await act(async () => {
        pending<WalkResult>(walks, at(handle, "sfen-a")).settle(walked);
      });

      expect(seen!.view.kind).toBe("absent");
      expect(seen!.failure).toBeNull();
    });
  });

  it("盤に局面がない状態から局面が入ると、検索を開始する", async () => {
    const view = mount(null);
    await act(async () => {
      await seen!.openBook("/books/a.db");
    });
    expect(seen!.view.kind).toBe("noPosition");
    expect(lookups.size).toBe(0);

    view.rerender(at_("sfen-a"));

    expect(seen!.view.kind).toBe("looking");
    expect([...lookups.keys()]).toEqual([at(nextHandle, "sfen-a")]);
  });

  it("結果が届く前に元の局面に戻ると、保持している結果を表示して、もう一度検索する", async () => {
    const { view, handle } = await openAt("sfen-a");
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });
    view.rerender(at_("sfen-b"));
    lookups.delete(at(handle, "sfen-a"));

    view.rerender(at_("sfen-a"));

    expect(rowMoves(seen!.view)).toEqual(["7g7f"]);
    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("2g2f")]));
    });
    expect(rowMoves(seen!.view)).toEqual(["2g2f"]);
  });

  describe("定跡を開き直している途中", () => {
    async function reopening(sfen = "sfen-a") {
      const { view, handle } = await openAt(sfen);
      openHold = deferred<Result<BookInfo, BookError>>();
      const hold = openHold;
      let opening!: ReturnType<BookContextType["openBook"]>;
      act(() => {
        opening = seen!.openBook("/books/b.db");
      });
      const finish = (result: Result<BookInfo, BookError>) =>
        act(async () => {
          hold.settle(result);
          await opening;
        });
      return { view, handle, finish };
    }

    it("開いていた定跡で検索を続けて、行は表示しない", async () => {
      const { view, handle } = await reopening();
      view.rerender(at_("sfen-b"));

      await act(async () => {
        pending<LookupResult>(lookups, at(handle, "sfen-b")).settle(Ok([move("7g7f")]));
      });
      expect(seen!.view).toEqual({ kind: "opening", path: "/books/b.db" });

      await act(async () => {
        pending<WalkResult>(walks, at(handle, "sfen-b")).settle(Err(failure("io")));
      });
      expect(seen!.view.kind).toBe("opening");
      expect(seen!.failure?.origin).toBe("walk");
    });

    it("開いていた定跡のハンドルが無効になると、その定跡だけを破棄する", async () => {
      const { handle } = await reopening();

      await act(async () => {
        pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Err(failure("invalid_handle")));
      });

      expect(seen!.view.kind).toBe("opening");
      expect(seen!.info).toBeNull();
      expect(seen!.failure?.origin).toBe("lookup");
    });

    it("失敗すると、開いていた定跡と行が残る", async () => {
      const { handle, finish } = await reopening();
      await act(async () => {
        pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
      });

      await act(async () => {
        pending<WalkResult>(walks, at(handle, "sfen-a")).settle(Ok([line("7g7f", 9)]));
      });
      expect(seen!.view.kind).toBe("opening");

      await finish(Err(failure("not_found")));

      expect(seen!.info?.handle).toBe(handle);
      expect(seen!.view).toEqual({
        kind: "rows",
        rows: [{ move: move("7g7f"), line: { state: "walked", line: line("7g7f", 9) } }],
      });
      expect(seen!.failure).toEqual({ origin: "open", error: failure("not_found") });
      expect(closed).toEqual([]);
    });

    it("盤の局面がなくなると、開いた後に、盤に局面がない状態になる", async () => {
      const { view, finish } = await reopening();
      view.rerender(at_(null));
      expect(seen!.view.kind).toBe("opening");

      await finish(Ok(info(++nextHandle, "/books/b.db")));

      expect(seen!.view.kind).toBe("noPosition");
      expect(seen!.info?.path).toBe("/books/b.db");
    });
  });

  describe.each([
    ["局面が定跡にない状態", Ok([]), "absent"],
    ["検索できなかった状態", Err(failure("io")), "unavailable"],
  ] as const)("%s", (_, result, kind) => {
    async function settled() {
      const opened = await openAt("sfen-a");
      await act(async () => {
        pending<LookupResult>(lookups, at(opened.handle, "sfen-a")).settle(result as LookupResult);
      });
      expect(seen!.view.kind).toBe(kind);
      return opened;
    }

    it("開き直すと、開いている途中になる", async () => {
      await settled();
      openHold = deferred<Result<BookInfo, BookError>>();

      act(() => void seen!.openBook("/books/b.db"));

      expect(seen!.view.kind).toBe("opening");
      expect(seen!.failure).toBeNull();
    });

    it("閉じると、定跡を開いていない状態になる", async () => {
      await settled();

      act(() => seen!.close());

      expect(seen!.view.kind).toBe("closed");
      expect(seen!.failure).toBeNull();
    });

    it("局面が変わると検索して、局面がなくなると盤に局面がない状態になる", async () => {
      const { view } = await settled();

      view.rerender(at_("sfen-b"));
      expect(seen!.view.kind).toBe("looking");

      view.rerender(at_(null));
      expect(seen!.view.kind).toBe("noPosition");
    });
  });

  it("検索が成功しても、検索している途中に設定された失敗は残る", async () => {
    const { handle } = await openAt("sfen-a");
    act(() => seen!.reportError(failure("io")));

    await act(async () => {
      pending<LookupResult>(lookups, at(handle, "sfen-a")).settle(Ok([move("7g7f")]));
    });

    expect(rowMoves(seen!.view)).toEqual(["7g7f"]);
    expect(seen!.failure).toEqual({ origin: "external", error: failure("io") });
  });

  it("定跡の外で起きた失敗も帯に載る", async () => {
    mount("sfen-a");

    await act(async () => {
      seen!.reportError(failure("unknown"));
    });

    expect(seen!.failure?.error.code).toBe("unknown");
  });
});
