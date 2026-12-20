import { describe, expect, it } from "vitest";

import { Color } from "@/shared/lib/shogi/values";
import { gameReducer } from "@/entities/game/model/reducer";
import { initialGameState } from "@/entities/game/model/types";
import { asBranchPlan, ROOT_CURSOR } from "@/entities/kifu/model/cursor";

describe("gameReducer", () => {
  // 同じ参照を返さないと state の identity が変わり、それだけで contextValue が
  // 作り直されて useGame() の消費者が全部再レンダする。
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

// 書き込みは並行しうる。コメントの自動保存は 900ms 後に、開いているポップオーバーや
// 確認ダイアログとは無関係に撃つ。真偽値で持つと、先に終わった1つが
// まだ書いている最中に「操作中」を解く。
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

  // 自動保存は行を止めない（利用者が起動していない）。
  // 同じ参照を返すので、それだけで useGame() の消費者が描き直されることも無い。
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

    // 止めない側が終わっても、止めている側は解けない
    const bgDone = gameReducer(blocking, { type: "write_ended", payload: { blocking: false } });
    expect(bgDone).toBe(blocking);
  });

  // A の保存が失敗して返ってきたときに B が読み込まれていると、
  // B を表す state に A の失敗理由が載る。描くと、
  // 別のファイルの失敗が新しく開いたファイルの上に出る。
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

  // 失敗したのは撃った1本であって、並行して走っている他の書き込みではない。
  it("set_error は走っている書き込みを終わらせない", () => {
    const writing = gameReducer(initialGameState, {
      type: "write_started",
      payload: { blocking: true },
    });
    const errored = gameReducer(writing, { type: "set_error", payload: "boom" });
    expect(errored.error).toBe("boom");
    expect(errored.isLoading).toBe(true);
  });

  // 0 に戻すと、走っている書き込みの write_ended が負へ落として
  // 以後 isLoading が二度と立たなくなる。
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

  // 棋譜を閉じるのも書き込みが走っている最中に起こる（ワークスペースの切り替え）。
  // 0 に戻すと、次の書き込みが 1 に上げたところへ古い1本の finally が着地して
  // まだ書いている最中に isLoading が解ける。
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

  /**
   * `reset_state` が返す欄を全部並べる。
   *
   * `initialGameState` を展開する分岐なので、書かなかった欄は黙って初期値へ戻る。
   * 戻ってはいけない欄（走っている書き込みの本数、盤の入れ替わりの回数、失敗の回数）が増えたとき、
   * この test が落ちて持ち越しの判断を通させるのが目的。
   * 欄を1つ足しただけで赤くなるので、期待値をここで更新すること。
   */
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
      // 持ち越す3つ（`boardSeq` は閉じたぶん1つ進む）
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

/**
 * 開いている棋譜を改名・移動しても、盤は載せ直さない。
 *
 * 載せ直すと file-tree が開いた時点で持った `jkfData` が盤に戻り、
 * 盤・棋譜一覧・カーソル・分岐の選択がその時点まで巻き戻る。
 * そこから1手指すと、間の編集を落とした棋譜が新しいパスへ保存される。
 */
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

  /**
   * 宛先を据え置く形では直らない。`persistence.absPath` は新しいパスで
   * 組み直されるので、`loadedAbsPath` が古いままだと `persistIfPossible` の
   * 突き合わせが二度と一致せず、改名した棋譜への書き込みが全部止まる。
   */
  it("張り替えた宛先は、新しいパスと一致する", () => {
    const renamed = gameReducer(opened, {
      type: "path_renamed",
      payload: { absPath: "/ws/移動先/a.kif" },
    });

    expect(renamed.loadedAbsPath).toBe("/ws/移動先/a.kif");
  });

  /**
   * 盤の中身が入れ替わったかを持つのは `boardSeq` だけ。ここで進めると、
   * それを見ている側（`boardSeq` の doc に3つ並ぶ）が改名を入れ替わりと読んで、
   * 開いているノートや確認ダイアログを捨てる。
   */
  it("盤の中身が入れ替わった回数は進めない", () => {
    const renamed = gameReducer(opened, {
      type: "path_renamed",
      payload: { absPath: "/ws/b.kif" },
    });

    expect(renamed.boardSeq).toBe(1);
  });

  /**
   * `loadedAbsPath` は「盤に載っている棋譜」。載っていないのに値を持つと
   * `FileNode` の `canSkipReopen` が真になり、その行は押しても開かなくなる。
   */
  it("盤に何も載っていなければ受けない", () => {
    const empty = { ...initialGameState };

    expect(gameReducer(empty, { type: "path_renamed", payload: { absPath: "/ws/b.kif" } })).toBe(
      empty,
    );
  });

  // 値が変わらないなら同じ参照を返す。新しい state を返すと、それだけで
  // contextValue が作り直されて useGame() の消費者が全部再レンダする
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

  // 書き込みに失敗したときに、置き換える前へ戻す。戻さないとメモリとディスクが
  // 食い違ったまま次の操作が積み上がり、分岐の削除では別の変化が消える。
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

  // 戻したことと、戻した理由は別々に伝わる必要がある。
  // ここで error を消すと、失敗を出した直後に自分で消すことになる。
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

  // 書き込みを待っている間に、別のファイルが読み込まれたり次の手が指されたりする。
  // 無条件に戻すと、その編集や読み込みを巻き戻しが消す。
  it("置いた棋譜がもう別物なら戻さない", () => {
    const jkfC = { header: {}, moves: [{}, {}, {}] };
    const now = { ...initialGameState, jkf: jkfC, cursor: cursorB };

    const restored = gameReducer(now, {
      type: "jkf_restored",
      // 置いたのは jkfB だったが、いまは jkfC（誰かが差し替えた）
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

  // コメントの自動保存は 900ms 後に撃つので、待っている間に利用者が手を進めている
  // ことがある。局面を動かさなかった書き込みの巻き戻しで盤と一覧まで戻すと、
  // 何も起きていないのに手数が黙って戻る。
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

// 盤の局面が替わる遷移だけが待ちを捨てる（`docs/state-transitions/game.md` の「成りの待ち」）。
// 押した画面からの振る舞いは `boardInput.test.tsx` が見る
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
