import { describe, expect, it } from "vitest";

import { Color } from "@/shared/lib/shogi/values";
import { gameReducer } from "@/entities/game/model/reducer";
import { initialGameState } from "@/entities/game/model/types";
import { asBranchPlan, ROOT_CURSOR } from "@/entities/kifu/model/cursor";

describe("gameReducer", () => {
  it("selectedPosition が既に null なら clear_selection で同じ state を返す", () => {
    const state = { ...initialGameState, selectedPosition: null };
    expect(gameReducer(state, { type: "clear_selection" })).toBe(state);
  });

  it("error が既に null なら clear_error で同じ state を返す", () => {
    const state = { ...initialGameState, error: null };
    expect(gameReducer(state, { type: "clear_error" })).toBe(state);
  });

  it("値が変わるときは新しい state を返す", () => {
    const selected = {
      ...initialGameState,
      selectedPosition: { type: "square", x: 7, y: 7 } as const,
    };
    const cleared = gameReducer(selected, { type: "clear_selection" });
    expect(cleared).not.toBe(selected);
    expect(cleared.selectedPosition).toBeNull();

    const errored = { ...initialGameState, error: "boom" };
    expect(gameReducer(errored, { type: "clear_error" }).error).toBeNull();
  });
});

describe("走っている書き込みを数える", () => {
  it("先に終わった1つでは isLoading が解けない", () => {
    const one = gameReducer(initialGameState, {
      type: "write_started",
      payload: { blocking: true },
    });
    const two = gameReducer(one, { type: "write_started", payload: { blocking: true } });
    expect(two.isLoading).toBe(true);

    const oneLeft = gameReducer(two, { type: "write_ended", payload: { blocking: true } });
    expect(oneLeft.isLoading).toBe(true);

    expect(
      gameReducer(oneLeft, { type: "write_ended", payload: { blocking: true } }).isLoading,
    ).toBe(false);
  });

  it("止めない書き込みは isLoading も state の identity も動かさない", () => {
    const bg = gameReducer(initialGameState, {
      type: "write_started",
      payload: { blocking: false },
    });
    expect(bg).toBe(initialGameState);

    const blocking = gameReducer(initialGameState, {
      type: "write_started",
      payload: { blocking: true },
    });
    expect(blocking.isLoading).toBe(true);

    const bgDone = gameReducer(blocking, { type: "write_ended", payload: { blocking: false } });
    expect(bgDone).toBe(blocking);
  });

  it("書こうとした棋譜がもう別物なら、失敗を積まない", () => {
    const placed = { header: {}, moves: [{}] };
    const other = { header: {}, moves: [{}, {}] };

    const onPlaced = gameReducer(
      { ...initialGameState, jkf: placed },
      { type: "write_failed", payload: { error: "boom", expectedJkf: placed } },
    );
    expect(onPlaced.error).toBe("boom");

    const moved = { ...initialGameState, jkf: other };
    expect(
      gameReducer(moved, { type: "write_failed", payload: { error: "boom", expectedJkf: placed } }),
    ).toBe(moved);
  });

  it("set_error は走っている書き込みを終わらせない", () => {
    const writing = gameReducer(initialGameState, {
      type: "write_started",
      payload: { blocking: true },
    });
    const errored = gameReducer(writing, { type: "set_error", payload: "boom" });
    expect(errored.error).toBe("boom");
    expect(errored.isLoading).toBe(true);
  });

  it("棋譜を読み込み直しても、走っている書き込みの本数は持ち越す", () => {
    const writing = gameReducer(initialGameState, {
      type: "write_started",
      payload: { blocking: true },
    });
    const loaded = gameReducer(writing, {
      type: "game_loaded",
      payload: {
        jkf: { header: {}, moves: [{}] },
        absPath: "/ws/a.kif",
        cursor: { tesuu: 0, forkPointers: [], tesuuPointer: "0,[]" } as never,
      },
    });
    expect(loaded.isLoading).toBe(true);
    expect(
      gameReducer(loaded, { type: "write_ended", payload: { blocking: true } }).isLoading,
    ).toBe(false);
  });

  it("棋譜を閉じても、走っている書き込みの本数は持ち越す", () => {
    const writing = gameReducer(initialGameState, {
      type: "write_started",
      payload: { blocking: true },
    });
    const reset = gameReducer(writing, { type: "reset_state" });
    expect(reset.jkf).toBeNull();
    expect(reset.isLoading).toBe(true);
    expect(gameReducer(reset, { type: "write_ended", payload: { blocking: true } }).isLoading).toBe(
      false,
    );
  });

  it("棋譜を閉じたとき、どの欄が初期値へ戻りどれが残るかを全部固定する", () => {
    const dirty = {
      ...initialGameState,
      jkf: { header: {}, moves: [{}] },
      loadedAbsPath: "/ws/a.kif",
      boardSeq: 4,
      loadFailedAbsPath: "/ws/b.kif",
      loadFailedSeq: 3,
      blockingWrites: 2,
      isLoading: true,
      error: "boom",
      trial: {
        origin: "9/9/9/9/9/9/9/9/9 b - 1",
        rows: [{ kind: "start", sfen: "9/9/9/9/9/9/9/9/9 b - 1" }],
        selected: 0,
        rearranging: false,
      },
      promotionAsk: { from: { x: 3, y: 4 }, to: { x: 3, y: 3 }, piece: "FU", color: Color.Black },
    } as typeof initialGameState;

    expect(gameReducer(dirty, { type: "reset_state" })).toEqual({
      jkf: null,
      cursor: null,
      branchPlan: asBranchPlan([]),
      selectedPosition: null,
      loadedAbsPath: null,
      loadFailedAbsPath: null,
      boardSeq: 5,
      loadFailedSeq: 3,
      blockingWrites: 2,
      isLoading: true,
      error: null,
      trial: null,
      promotionAsk: null,
    });
  });
});

describe("path_renamed", () => {
  const jkf = { header: {}, moves: [{}, {}] };
  const cursor = { tesuu: 1, forkPointers: [], tesuuPointer: "1,[]" } as never;

  const opened = {
    ...initialGameState,
    jkf,
    cursor,
    branchPlan: asBranchPlan([{ te: 1, forkIndex: 0 }]),
    loadedAbsPath: "/ws/a.kif",
    boardSeq: 1,
  };

  it("宛先だけを張り替え、棋譜・カーソル・計画は動かさない", () => {
    const renamed = gameReducer(opened, {
      type: "path_renamed",
      payload: { absPath: "/ws/b.kif" },
    });

    expect(renamed.loadedAbsPath).toBe("/ws/b.kif");
    expect(renamed.jkf).toBe(jkf);
    expect(renamed.cursor).toBe(cursor);
    expect(renamed.branchPlan).toEqual([{ te: 1, forkIndex: 0 }]);
  });

  it("張り替えた宛先は、新しいパスと一致する", () => {
    const renamed = gameReducer(opened, {
      type: "path_renamed",
      payload: { absPath: "/ws/移動先/a.kif" },
    });

    expect(renamed.loadedAbsPath).toBe("/ws/移動先/a.kif");
  });

  it("盤の中身が入れ替わった回数は進めない", () => {
    const renamed = gameReducer(opened, {
      type: "path_renamed",
      payload: { absPath: "/ws/b.kif" },
    });

    expect(renamed.boardSeq).toBe(1);
  });

  it("盤に何も載っていなければ受けない", () => {
    const empty = { ...initialGameState };

    expect(gameReducer(empty, { type: "path_renamed", payload: { absPath: "/ws/b.kif" } })).toBe(
      empty,
    );
  });

  it("宛先が変わらないなら同じ state を返す", () => {
    expect(gameReducer(opened, { type: "path_renamed", payload: { absPath: "/ws/a.kif" } })).toBe(
      opened,
    );
  });
});

describe("jkf_restored", () => {
  const jkfA = { header: {}, moves: [{}] };
  const jkfB = { header: {}, moves: [{}, {}] };
  const cursorA = { tesuu: 0, forkPointers: [], tesuuPointer: "0,[]" } as never;
  const cursorB = { tesuu: 1, forkPointers: [], tesuuPointer: "1,[]" } as never;

  it("棋譜・カーソル・計画をまとめて戻す", () => {
    const replaced = gameReducer(
      { ...initialGameState, jkf: jkfA, cursor: cursorA, branchPlan: asBranchPlan([]) },
      {
        type: "jkf_replaced",
        payload: {
          jkf: jkfB,
          cursor: cursorB,
          branchPlan: asBranchPlan([{ te: 1, forkIndex: 0 }]),
        },
      },
    );
    expect(replaced.jkf).toBe(jkfB);

    const restored = gameReducer(replaced, {
      type: "jkf_restored",
      payload: {
        jkf: jkfA,
        cursor: cursorA,
        branchPlan: asBranchPlan([]),
        expectedJkf: jkfB,
        restoreCursor: true,
      },
    });

    expect(restored.jkf).toBe(jkfA);
    expect(restored.cursor).toBe(cursorA);
    expect(restored.branchPlan).toEqual([]);
  });

  it("error は消さない", () => {
    const restored = gameReducer(
      { ...initialGameState, jkf: jkfB, error: "書き込みに失敗しました" },
      {
        type: "jkf_restored",
        payload: {
          jkf: jkfA,
          cursor: null,
          branchPlan: asBranchPlan([]),
          expectedJkf: jkfB,
          restoreCursor: true,
        },
      },
    );

    expect(restored.error).toBe("書き込みに失敗しました");
  });

  it("置いた棋譜がもう別物なら戻さない", () => {
    const jkfC = { header: {}, moves: [{}, {}, {}] };
    const now = { ...initialGameState, jkf: jkfC, cursor: cursorB };

    const restored = gameReducer(now, {
      type: "jkf_restored",
      payload: {
        jkf: jkfA,
        cursor: cursorA,
        branchPlan: asBranchPlan([]),
        expectedJkf: jkfB,
        restoreCursor: true,
      },
    });

    expect(restored).toBe(now);
  });

  it("局面を動かさなかった書き込みでは、カーソルも計画も戻さない", () => {
    const placed = {
      ...initialGameState,
      jkf: jkfB,
      cursor: cursorB,
      branchPlan: asBranchPlan([{ te: 1, forkIndex: 0 }]),
    };

    const restored = gameReducer(placed, {
      type: "jkf_restored",
      payload: {
        jkf: jkfA,
        cursor: cursorA,
        branchPlan: asBranchPlan([]),
        expectedJkf: jkfB,
        restoreCursor: false,
      },
    });

    expect(restored.jkf).toBe(jkfA);
    expect(restored.cursor).toBe(cursorB);
    expect(restored.branchPlan).toEqual([{ te: 1, forkIndex: 0 }]);
  });
});

describe("成りの待ち", () => {
  const ask = {
    from: { x: 3, y: 4 },
    to: { x: 3, y: 3 },
    piece: "FU",
    color: Color.Black,
  } as const;
  const trial = {
    origin: "9/9/9/9/9/9/9/9/9 b - 1",
    rows: [{ kind: "start", sfen: "9/9/9/9/9/9/9/9/9 b - 1" }],
    selected: 0,
    rearranging: false,
  } as const;
  const asking = {
    ...initialGameState,
    jkf: { header: {}, moves: [{}] },
    cursor: ROOT_CURSOR,
    selectedPosition: { type: "square", x: 3, y: 4 },
    promotionAsk: ask,
  } as typeof initialGameState;

  it("駒の選択を解いても、局面が同じ棋譜の置き換えでも残る", () => {
    expect(gameReducer(asking, { type: "clear_selection" }).promotionAsk).toBe(ask);
    const replaced = gameReducer(asking, {
      type: "jkf_replaced",
      payload: {
        jkf: { header: {}, moves: [{}] },
        cursor: ROOT_CURSOR,
        branchPlan: asBranchPlan([]),
      },
    });
    expect(replaced.promotionAsk).toBe(ask);
  });

  it("載せ直しと、検討盤の出入り・更新で捨てる", () => {
    const loaded = gameReducer(asking, {
      type: "game_loaded",
      payload: { jkf: { header: {}, moves: [{}] }, absPath: "/w/a.kif", cursor: ROOT_CURSOR },
    });
    expect(loaded.promotionAsk).toBeNull();

    const entered = gameReducer(asking, { type: "trial_updated", payload: { trial } });
    expect(entered.promotionAsk).toBeNull();

    const inTrial = { ...asking, trial };
    expect(gameReducer(inTrial, { type: "trial_exited" }).promotionAsk).toBeNull();
    const rearranging = { trial: { ...trial, rearranging: true } };
    expect(
      gameReducer(inTrial, { type: "trial_updated", payload: rearranging }).promotionAsk,
    ).toBeNull();
  });

  it("答えたら降ろし、待っていなければ同じ state を返す", () => {
    expect(gameReducer(asking, { type: "promotion_answered" }).promotionAsk).toBeNull();
    expect(gameReducer(initialGameState, { type: "promotion_answered" })).toBe(initialGameState);
  });
});
