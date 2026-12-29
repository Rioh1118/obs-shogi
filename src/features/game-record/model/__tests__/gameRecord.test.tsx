// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider, useGame, type GameContextType, type GamePersistence } from "@/entities/game";
import {
  GameSessionProvider,
  useGameSession,
  type GameId,
  type GameStartRequest,
  type RulingAdapter,
} from "@/entities/game-session";
import { ROOT_CURSOR } from "@/entities/kifu/model/cursor";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Ok } from "@/shared/lib/result";
import { GameRecordProvider } from "@/features/game-record/model/provider";
import { useGameRecord } from "@/features/game-record/model/useGameRecord";
import { GameRecordBridge } from "@/features/game-record/ui/GameRecordBridge";
import type { GameRecordContextValue, RecordTarget } from "@/features/game-record/model/types";

type GameSettings = GameStartRequest["settings"];
type GameEvent = Parameters<
  Parameters<typeof import("@/entities/game-session/api/events").listenToGameEvents>[0]
>[0];

const tauri = vi.hoisted(() => ({
  startGame: vi.fn(),
  submitGameMove: vi.fn(async () => undefined),
  continueGame: vi.fn(async () => undefined),
  endGameByRule: vi.fn(async () => undefined),
  resignGame: vi.fn(async () => undefined),
  abortGame: vi.fn(async () => undefined),
  closeGame: vi.fn(async () => undefined),
  getGameState: vi.fn(),
  listGames: vi.fn(),
  ALREADY_OVER: "game is already over" as const,
}));

vi.mock(
  "@/entities/game-session/api/tauri",
  () => tauri satisfies typeof import("@/entities/game-session/api/tauri"),
);

const events = vi.hoisted(() => ({ emit: null as ((event: GameEvent) => void) | null }));

vi.mock(
  "@/entities/game-session/api/events",
  () =>
    ({
      listenToGameEvents: async (callback: (event: GameEvent) => void) => {
        events.emit = callback;
        return () => {};
      },
    }) satisfies typeof import("@/entities/game-session/api/events"),
);

const disk = vi.hoisted(() => ({
  writes: [] as { jkf: JKFData; path: string }[],
  hold: false,
  failNext: null as string | null,
  pending: [] as (() => void)[],
}));

vi.mock("@/entities/kifu/api/tauri", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/kifu/api/tauri")>();
  return {
    ...actual,
    writeKifuToFile: async (jkf: JKFData, path: string) => {
      disk.writes.push({ jkf, path });
      const failure = disk.failNext;
      disk.failNext = null;
      if (disk.hold) await new Promise<void>((resolve) => disk.pending.push(resolve));
      return failure === null ? { success: true } : { success: false, error: failure };
    },
  } satisfies typeof import("@/entities/kifu/api/tauri");
});

const tree = vi.hoisted(() => ({
  existing: new Set<string>(),
  failCreate: null as string | null,
  failDiscard: null as string | null,
  selected: [] as string[],
  discarded: [] as { absPath: string; returnTo: string | null }[],
  active: null as string | null,
  forced: [] as unknown[],
  listed: (): Promise<void> => Promise.resolve(),
  discardDone: (): Promise<void> => Promise.resolve(),
}));

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  type Tree = ReturnType<typeof actual.useFileTree>;
  const createRecordFile: Tree["createRecordFile"] = async (folder, fileName, jkf) => {
    const path = `${folder}/${fileName}`;
    if (tree.failCreate !== null) {
      return {
        success: false,
        error: { code: tree.failCreate, message: tree.failCreate },
      } as never;
    }
    if (tree.existing.has(path)) {
      return { success: false, error: { code: "already_exists", message: "exists" } } as never;
    }
    tree.existing.add(path);
    disk.writes.push({ jkf, path });
    if (disk.hold) await new Promise<void>((resolve) => disk.pending.push(resolve));
    return { success: true, data: { path, listed: tree.listed() } };
  };
  const selectNodeByAbsPath: Tree["selectNodeByAbsPath"] = (path, opts) => {
    tree.selected.push(path);
    tree.forced.push(opts?.forceReopen);
    void seen?.board.loadGame(lastWrittenTo(path), path);
    return true;
  };
  const discardRecordFile: Tree["discardRecordFile"] = async (absPath, returnTo) => {
    tree.discarded.push({ absPath, returnTo });
    await tree.discardDone();
    if (tree.failDiscard !== null) {
      return {
        success: false,
        error: { code: tree.failDiscard, message: tree.failDiscard },
      } as never;
    }
    tree.existing.delete(absPath);
    return { success: true, data: undefined };
  };
  return {
    ...actual,
    useFileTree: () =>
      ({
        createRecordFile,
        discardRecordFile,
        selectNodeByAbsPath,
        activeKifuPath: tree.active,
      }) as unknown as Tree,
  } satisfies typeof import("@/entities/file-tree");
});

const STARTED_AT = new Date(2026, 11, 9, 15, 30, 12);
const FOLDER = "/w/対局";
const RECORD = `${FOLDER}/20261209_153012 あなた vs エンジン.kif`;
const OTHER = "/w/other.kif";
const HIRATE: JKFData = { header: {}, moves: [{}] };
const TARGET: RecordTarget = {
  folder: FOLDER,
  format: "kif",
  startsFrom: { jkf: HIRATE, cursor: ROOT_CURSOR },
};
const NEXT_TARGET: RecordTarget = { ...TARGET, folder: "/w/別" };
const NEXT_RECORD = "/w/別/20261209_153012 あなた vs エンジン.kif";
const GAME_ID = "g1" as GameId;

const SETTINGS: GameSettings = {
  black: { kind: "human", name: "あなた" },
  white: { kind: "engine", name: "エンジン", enginePath: "/e/engine" },
  blackTime: { mainMs: 600_000, byoyomiMs: 0, incrementMs: 0 },
  whiteTime: { mainMs: 600_000, byoyomiMs: 0, incrementMs: 0 },
  startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
};

const CLOCKS = {
  black: { mainMs: 600_000, byoyomiMs: 0 },
  white: { mainMs: 600_000, byoyomiMs: 0 },
  running: null,
};

const alwaysContinue: RulingAdapter = { judge: () => ({ kind: "continue" }) };

const boardSave = vi.fn(async () => Ok(undefined));

type Seen = {
  record: GameRecordContextValue;
  board: GameContextType;
  session: ReturnType<typeof useGameSession>;
};
let seen: Seen | null = null;

function Probe() {
  seen = { record: useGameRecord(), board: useGame(), session: useGameSession() };
  return null;
}

function current(): Seen {
  if (seen === null) throw new Error("Probe が描かれていない");
  return seen;
}

function mount(boardPath: string, ruling: RulingAdapter = alwaysContinue) {
  const persistence: GamePersistence = { absPath: boardPath, save: boardSave };
  return render(
    <GameSessionProvider ruling={ruling}>
      <GameRecordProvider>
        <GameProvider persistence={persistence}>
          <GameRecordBridge />
          <Probe />
        </GameProvider>
      </GameRecordProvider>
    </GameSessionProvider>,
  );
}

async function openOnBoard(path: string, jkf: JKFData = HIRATE) {
  await act(async () => {
    const loaded = await current().board.loadGame(jkf, path);
    expect(loaded.success).toBe(true);
  });
}

async function startRecorded(target: RecordTarget = TARGET) {
  await act(async () => {
    await current().record.startRecordedGame({ settings: SETTINGS }, target);
  });
}

async function emit(event: GameEvent) {
  await act(async () => {
    events.emit?.(event);
    await Promise.resolve();
  });
}

const BLACK = "black" as const;
const WHITE = "white" as const;

async function decide(
  side: typeof BLACK | typeof WHITE,
  usiMove: string,
  elapsedMs: number,
  gameId = GAME_ID,
) {
  await emit({ type: "moveDecided", gameId, side, usiMove, elapsedMs, clocks: CLOCKS });
  await emit({ type: "turnChanged", gameId, side: side === BLACK ? WHITE : BLACK, clocks: CLOCKS });
}

type OverResult = Extract<GameEvent, { type: "over" }>["result"];

async function finish(
  gameId = GAME_ID,
  result: OverResult = { winner: "black", reason: "resign", detail: null },
) {
  await emit({ type: "over", gameId, result, clocks: CLOCKS });
}

async function releaseWrites() {
  await act(async () => {
    while (disk.pending.length > 0) {
      disk.pending.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

function lastMove() {
  const moves = lastWritten().moves;
  return moves[moves.length - 1];
}

function lastWritten(): JKFData {
  return lastWrittenTo(RECORD);
}

function lastWrittenTo(path: string): JKFData {
  const writes = disk.writes.filter((w) => w.path === path);
  if (writes.length === 0) throw new Error(`${path} に書いていない`);
  return writes[writes.length - 1].jkf;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(STARTED_AT);
  tree.existing = new Set();
  tree.failCreate = null;
  tree.failDiscard = null;
  tree.selected = [];
  tree.forced = [];
  tree.discarded = [];
  tree.listed = () => Promise.resolve();
  tree.discardDone = () => Promise.resolve();
  tree.active = null;
  seen = null;
  events.emit = null;
  disk.writes = [];
  disk.hold = false;
  disk.failNext = null;
  disk.pending = [];
  vi.clearAllMocks();
  tauri.startGame.mockResolvedValue(GAME_ID);
});

afterEach(() => {
  disk.hold = false;
  disk.pending.splice(0).forEach((release) => release());
  cleanup();
  vi.useRealTimers();
});

describe("記録先へ書く", () => {
  test("盤が別の棋譜を開いている間も、決まった手を消費時間つきで記録先へ書く", async () => {
    mount(OTHER);
    await startRecorded();
    await openOnBoard(OTHER);

    await decide(BLACK, "7g7f", 3_400);
    await decide(WHITE, "3c3d", 65_000);

    const moves = lastWritten().moves;
    expect(moves).toHaveLength(3);
    expect(moves[1]).toMatchObject({
      move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU" },
      time: { now: { h: 0, m: 0, s: 3 }, total: { h: 0, m: 0, s: 3 } },
    });
    expect(moves[2]).toMatchObject({
      move: { from: { x: 3, y: 3 }, to: { x: 3, y: 4 }, piece: "FU" },
      time: { now: { h: 0, m: 1, s: 5 }, total: { h: 0, m: 1, s: 5 } },
    });
    expect(current().board.state.loadedAbsPath).toBe(OTHER);
    expect(current().board.view.totalMoves).toBe(0);
    expect(boardSave).not.toHaveBeenCalled();
  });

  test("エンジンの手には、その手を決めた読みを読み筋のコメントに書く。人の手には書かない", async () => {
    mount(OTHER);
    await startRecorded();

    await decide(BLACK, "7g7f", 2_000);
    await emit({
      type: "searchInfo",
      gameId: GAME_ID,
      side: WHITE,
      result: {
        candidates: [
          {
            rank: 1,
            depth: 12,
            evaluation: { value: 35, kind: "Centipawn" },
            pv_line: ["3c3d", "2g2f"],
          },
        ],
      },
    });
    await decide(WHITE, "3c3d", 5_000);

    const moves = lastWritten().moves;
    expect(moves[1].comments).toBeUndefined();
    expect(moves[2].comments).toEqual(["*対局 深さ 12 評価値 -35 読み筋 ▲２六歩(27)"]);
  });

  test("消費時間の合計は手番ごとに数える", async () => {
    mount(OTHER);
    await startRecorded();

    await decide(BLACK, "7g7f", 2_000);
    await decide(WHITE, "3c3d", 5_000);
    await decide(BLACK, "2g2f", 3_000);

    expect(lastWritten().moves[3]).toMatchObject({
      time: { now: { s: 3 }, total: { s: 5 } },
    });
  });

  test("書き始める棋譜の手の消費時間を、合計に引き継ぐ", async () => {
    const opened: JKFData = {
      header: {},
      moves: [
        {},
        {
          move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU", color: 0 },
          time: { now: { m: 1, s: 30 }, total: { h: 0, m: 1, s: 30 } },
        },
      ],
    };
    mount(OTHER);
    await startRecorded({
      ...TARGET,
      startsFrom: { jkf: opened, cursor: { tesuu: 1, forkPointers: [] } },
    });

    await decide(WHITE, "3c3d", 2_000);
    await decide(BLACK, "2g2f", 5_000);

    expect(lastWritten().moves[3]).toMatchObject({
      time: { now: { s: 5 }, total: { h: 0, m: 1, s: 35 } },
    });
  });

  test("押したら、ヘッダを付けた書き始めの棋譜を書く", async () => {
    mount(OTHER);
    await startRecorded();

    expect(lastWritten()).toEqual({
      header: {
        先手: "あなた",
        後手: "エンジン",
        開始日時: "2026/12/09 15:30:12",
        持ち時間: "10分切れ負け",
      },
      moves: [{}],
    });
  });

  test("開いている棋譜の途中から始めると、選んでいる手順だけを写し、開いていた棋譜は書かない", async () => {
    const fu = (x: number, y: number, color: 0 | 1) => ({
      from: { x, y },
      to: { x, y: color === 0 ? y - 1 : y + 1 },
      piece: "FU" as const,
      color,
    });
    const opened: JKFData = {
      header: { 先手: "研究", 棋戦: "練習", 手合割: "平手" },
      moves: [
        { comments: ["開始局面のメモ"] },
        { move: fu(7, 7, 0), time: { now: { m: 0, s: 4 }, total: { h: 0, m: 0, s: 4 } } },
        {
          move: fu(3, 3, 1),
          comments: ["本譜の手"],
          forks: [[{ move: fu(8, 3, 1), comments: ["変化の手"] }]],
        },
        { move: fu(2, 7, 0) },
      ],
    };
    const before = structuredClone(opened);
    mount(OTHER);
    await openOnBoard(OTHER, opened);

    await startRecorded({
      ...TARGET,
      startsFrom: { jkf: opened, cursor: { tesuu: 2, forkPointers: [{ te: 2, forkIndex: 0 }] } },
    });

    expect(lastWritten()).toEqual({
      header: {
        手合割: "平手",
        先手: "あなた",
        後手: "エンジン",
        開始日時: "2026/12/09 15:30:12",
        持ち時間: "10分切れ負け",
      },
      moves: [
        {},
        { move: fu(7, 7, 0), time: { now: { m: 0, s: 4 }, total: { h: 0, m: 0, s: 4 } } },
        { move: fu(8, 3, 1) },
      ],
    });
    expect(opened).toEqual(before);
    expect(disk.writes.map((w) => w.path)).not.toContain(OTHER);
    expect(boardSave).not.toHaveBeenCalled();
  });

  test("書き込みを重ねず、返ったら最新の中身を書く", async () => {
    mount(OTHER);
    await startRecorded();
    expect(disk.writes).toHaveLength(2);
    disk.hold = true;

    await decide(BLACK, "7g7f", 1_000);
    await decide(WHITE, "3c3d", 1_000);
    await decide(BLACK, "2g2f", 1_000);
    expect(disk.writes).toHaveLength(3);

    await releaseWrites();

    expect(disk.writes).toHaveLength(4);
    expect(lastWritten().moves).toHaveLength(4);
  });

  test("書けなかったら理由を持ち、次に書けたら消える", async () => {
    mount(OTHER);
    await startRecorded();

    disk.failNext = "フォルダがありません";
    await decide(BLACK, "7g7f", 1_000);
    expect(current().record.record?.failure).toBe("フォルダがありません");
    expect(current().record.record?.createFailure).toBeNull();
    expect(current().record.record?.rewrites).toBe(true);

    await decide(WHITE, "3c3d", 1_000);
    expect(current().record.record?.failure).toBeNull();
    expect(lastWritten().moves).toHaveLength(3);
  });

  test("棋譜に組めない手が来たら理由を持ち、その後の手は足さない", async () => {
    mount(OTHER);
    await startRecorded();

    await decide(BLACK, "3c3d", 1_000);
    await decide(WHITE, "7g7f", 1_000);

    expect(current().record.record?.failure).toContain("3c3d");
    expect(current().record.record?.rewrites).toBe(false);
    expect(lastWritten().moves).toHaveLength(1);
  });

  test("書けなかった後に組めなかったら、書き直すとは言わない", async () => {
    mount(OTHER);
    await startRecorded();

    disk.failNext = "フォルダがありません";
    await decide(BLACK, "7g7f", 1_000);
    await decide(WHITE, "7g7f", 1_000);

    expect(current().record.record?.failure).toContain("7g7f");
    expect(current().record.record?.rewrites).toBe(false);
  });
});

test("時計の合図だけでは、記録の中身を作り直さない", async () => {
  mount(OTHER);
  await startRecorded();
  await decide(BLACK, "7g7f", 1_000);
  const before = seen!.record.record;

  await emit({ type: "clockUpdated", gameId: GAME_ID, clocks: CLOCKS });
  await emit({ type: "clockUpdated", gameId: GAME_ID, clocks: CLOCKS });

  expect(seen!.record.record, "時計の合図で記録の中身が作り直されている").toBe(before);
});

describe("終局を棋譜に書く", () => {
  test("投了で終わったら、最後の手を投了にし、ヘッダに終了日時を書く", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);

    vi.setSystemTime(new Date(2026, 11, 9, 15, 45, 0));
    await finish(GAME_ID, { winner: "black", reason: "resign", detail: null });

    expect(lastMove()).toEqual({ special: "TORYO" });
    expect(lastWritten().header).toMatchObject({
      開始日時: "2026/12/09 15:30:12",
      終了日時: "2026/12/09 15:45:00",
    });
    expect(lastWritten().header).not.toHaveProperty("勝敗");
  });

  test("終局の手は、最後の書き込みが返る前に進行が描き直されても1回だけ書く", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    disk.hold = true;
    await finish();
    await emit({ type: "clockUpdated", gameId: GAME_ID, clocks: CLOCKS });

    await releaseWrites();

    expect(lastWritten().moves).toEqual([{}, expect.anything(), { special: "TORYO" }]);
  });

  test("中断で終わったら、最後の手を中断にする", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish(GAME_ID, { winner: null, reason: "aborted", detail: null });

    expect(lastMove()).toEqual({ special: "CHUDAN" });
  });

  test("1手も指さずに終わったら、開始局面の直後に書く", async () => {
    mount(OTHER);
    await startRecorded();
    await finish(GAME_ID, { winner: null, reason: "aborted", detail: null });

    expect(lastWritten().moves).toEqual([{}, { special: "CHUDAN" }]);
  });

  test("特殊な手の種類が無い終局は、最後の手のコメントに結果を書く", async () => {
    const perpetual: RulingAdapter = {
      judge: () => ({
        kind: "over",
        ending: "perpetualCheck",
        winner: "white",
        detail: "連続王手の千日手",
      }),
    };
    mount(OTHER, perpetual);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish(GAME_ID, { winner: "white", reason: "rule", detail: "連続王手の千日手" });

    const moves = lastWritten().moves;
    expect(moves).toHaveLength(2);
    expect(moves[1].comments).toEqual(["対局の結果: 連続王手の千日手。後手の勝ち"]);
  });

  test("1手も無くコメントに書く終局は、開始局面のコメントに書く", async () => {
    mount(OTHER);
    await startRecorded();
    await finish(GAME_ID, { winner: "white", reason: "engineFailure", detail: null });

    expect(lastWritten().moves).toEqual([{ comments: ["対局の結果: エンジンの異常。後手の勝ち"] }]);
  });

  test("詰みの裁定で終わったら、最後の手を詰みにする", async () => {
    const mate: RulingAdapter = {
      judge: () => ({ kind: "over", ending: "checkmate", winner: "black", detail: "詰み" }),
    };
    mount(OTHER, mate);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish(GAME_ID, { winner: "black", reason: "rule", detail: "詰み" });

    expect(lastMove()).toEqual({ special: "TSUMI" });
  });

  test("棋譜に組めない手の後に終わったら、結果を書かない", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "3c3d", 1_000);
    await finish();

    expect(lastWritten().moves).toEqual([{}]);
    expect(lastWritten().header).not.toHaveProperty("終了日時");
  });
});

describe("記録先の棋譜を作る", () => {
  test("押したら、記録先のフォルダに名前を付けて作り、ツリーで選んで盤に開く", async () => {
    mount(OTHER);
    await openOnBoard(OTHER);
    await startRecorded();

    expect(current().record.record).toMatchObject({ absPath: RECORD, holding: true });
    expect(tree.selected).toEqual([RECORD]);
    expect(current().board.state.loadedAbsPath).toBe(RECORD);
  });

  test("エンジンを待つ前に作って盤に開き、名前は押した時刻、開始日時は始まりきった時刻にする", async () => {
    let started: (gameId: GameId) => void = () => {};
    tauri.startGame.mockReturnValueOnce(new Promise<GameId>((resolve) => (started = resolve)));
    mount(OTHER);

    let starting: Promise<unknown> = Promise.resolve();
    await act(async () => {
      starting = current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(current().session.view.kind).toBe("starting");
    expect(current().record.record).toMatchObject({ absPath: RECORD, holding: true });
    expect(current().board.state.loadedAbsPath).toBe(RECORD);
    expect(lastWritten().header["開始日時"]).toBe("2026/12/09 15:30:12");

    vi.setSystemTime(new Date(2026, 11, 9, 15, 30, 43));
    await act(async () => {
      started(GAME_ID);
      await starting;
    });

    expect(current().record.record?.absPath).toBe(RECORD);
    expect(lastWritten().header["開始日時"]).toBe("2026/12/09 15:30:43");
  });

  test("作った棋譜がツリーに載る前にエンジンを起動し、載ってから盤に開く", async () => {
    let list = () => {};
    tree.listed = () => new Promise<void>((resolve) => (list = resolve));
    mount(OTHER);

    await act(async () => {
      void current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tauri.startGame).toHaveBeenCalledTimes(1);
    expect(tree.selected).toEqual([]);

    await act(async () => {
      list();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tree.selected).toEqual([RECORD]);
    expect(current().board.state.loadedAbsPath).toBe(RECORD);
  });

  test("ツリーに載る前に始められなかったら、載っても盤に開かない", async () => {
    let list = () => {};
    tree.listed = () => new Promise<void>((resolve) => (list = resolve));
    tauri.startGame.mockRejectedValueOnce("engine did not answer usiok");
    mount(OTHER);
    await startRecorded();
    expect(tree.discarded).toEqual([{ absPath: RECORD, returnTo: null }]);

    await act(async () => {
      list();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tree.selected).toEqual([]);
  });

  test("始められなかった棋譜を消している間にツリーに載っても、盤に開かない", async () => {
    let list = () => {};
    tree.listed = () => new Promise<void>((resolve) => (list = resolve));
    let discarded = () => {};
    tree.discardDone = () => new Promise<void>((resolve) => (discarded = resolve));
    tauri.startGame.mockRejectedValueOnce("engine did not answer usiok");
    mount(OTHER);

    let starting: Promise<unknown> = Promise.resolve();
    await act(async () => {
      starting = current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tree.discarded).toEqual([{ absPath: RECORD, returnTo: null }]);

    await act(async () => {
      list();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tree.selected).toEqual([]);

    await act(async () => {
      discarded();
      await starting;
    });
  });

  test("作り終えるまで、エンジンを起動しない", async () => {
    mount(OTHER);
    disk.hold = true;
    let starting: Promise<unknown> = Promise.resolve();
    await act(async () => {
      starting = current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(current().record.record).toMatchObject({ absPath: null, creating: true });
    expect(tauri.startGame).not.toHaveBeenCalled();

    await releaseWrites();
    await act(async () => {
      await starting;
    });

    expect(tauri.startGame).toHaveBeenCalledTimes(1);
    expect(current().record.record).toMatchObject({ absPath: RECORD, creating: false });
  });

  test("始まりきる前に終局が届いても、作った棋譜に結果を書く", async () => {
    let started: (gameId: GameId) => void = () => {};
    tauri.startGame.mockReturnValueOnce(new Promise<GameId>((resolve) => (started = resolve)));
    mount(OTHER);

    let starting: Promise<unknown> = Promise.resolve();
    await act(async () => {
      starting = current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await finish();
    await act(async () => {
      started(GAME_ID);
      await starting;
    });

    expect(current().session.view.kind).toBe("over");
    expect(lastWritten().moves).toEqual([{}, { special: "TORYO" }]);
    expect(tree.discarded).toEqual([]);
  });

  test("同じ名前があれば番号を足した名前で作り、在るファイルは変えない", async () => {
    tree.existing.add(RECORD);
    mount(OTHER);
    await startRecorded();

    const second = `${FOLDER}/20261209_153012 あなた vs エンジン (2).kif`;
    expect(current().record.record?.absPath).toBe(second);
    expect(disk.writes.map((w) => w.path)).toEqual([second, second]);
  });

  test("手が決まって書き直しても、ヘッダは残る", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);

    expect(lastWritten().header).toEqual({
      先手: "あなた",
      後手: "エンジン",
      開始日時: "2026/12/09 15:30:12",
      持ち時間: "10分切れ負け",
    });
  });

  test("作れなかったら、エンジンを起動せず、理由を持って記録先を返す", async () => {
    tree.failCreate = "permission_denied";
    mount(OTHER);
    await startRecorded();

    expect(tauri.startGame).not.toHaveBeenCalled();
    expect(current().session.view.kind).toBe("idle");
    expect(current().record.record).toMatchObject({
      absPath: null,
      holding: false,
      creating: false,
    });
    expect(current().record.record?.createFailure).toEqual(expect.any(String));
    expect(disk.writes).toHaveLength(0);
    expect(tree.selected).toEqual([]);
  });
});

describe("始められなかった対局の棋譜を消す", () => {
  test("起動に失敗したら、作った棋譜を消し、押す前に開いていた棋譜へ戻す", async () => {
    tauri.startGame.mockRejectedValueOnce("engine did not answer usiok");
    tree.active = OTHER;
    mount(OTHER);
    await startRecorded();

    expect(tree.discarded).toEqual([{ absPath: RECORD, returnTo: OTHER }]);
    expect(current().record.record).toMatchObject({
      absPath: null,
      holding: false,
      undiscardedPath: null,
    });
  });

  test("押す前に棋譜を開いていなければ、戻す先は無い", async () => {
    tauri.startGame.mockRejectedValueOnce("engine did not answer usiok");
    mount(OTHER);
    await startRecorded();

    expect(tree.discarded).toEqual([{ absPath: RECORD, returnTo: null }]);
  });

  test("消せなかったら、そのパスを持つ", async () => {
    tauri.startGame.mockRejectedValueOnce("engine did not answer usiok");
    tree.failDiscard = "permission_denied";
    mount(OTHER);
    await startRecorded();

    expect(current().record.record).toMatchObject({ holding: false, undiscardedPath: RECORD });
  });

  test("始まりきる前に対局を閉じたら、作った棋譜を消す", async () => {
    let started: (gameId: GameId) => void = () => {};
    tauri.startGame.mockReturnValueOnce(new Promise<GameId>((resolve) => (started = resolve)));
    mount(OTHER);
    let starting: Promise<unknown> = Promise.resolve();
    await act(async () => {
      starting = current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      await current().session.closeSession();
    });
    await act(async () => {
      started(GAME_ID);
      await starting;
    });

    expect(tree.discarded).toEqual([{ absPath: RECORD, returnTo: null }]);
    expect(current().record.record?.holding).toBe(false);
  });

  test("始まりきった対局を閉じても、棋譜は消さない", async () => {
    mount(OTHER);
    await startRecorded();

    await act(async () => {
      await current().session.closeSession();
    });

    expect(tree.discarded).toEqual([]);
  });
});

describe("記録先を盤へ返す", () => {
  test("終局して最後の書き込みが返ったら、記録先を盤へ返す", async () => {
    mount(OTHER);
    await startRecorded();
    disk.hold = true;

    await decide(BLACK, "7g7f", 1_000);
    await finish();
    expect(current().record.record?.holding).toBe(true);

    await releaseWrites();

    expect(current().record.record?.holding).toBe(false);
    expect(lastWritten().moves).toEqual([{}, expect.anything(), { special: "TORYO" }]);
  });

  test("最後の書き込みに失敗しても記録先を盤へ返し、理由は残す", async () => {
    mount(OTHER);
    await startRecorded();

    await decide(BLACK, "7g7f", 1_000);
    disk.failNext = "書けません";
    await finish();

    expect(current().record.record).toMatchObject({ holding: false, failure: "書けません" });
  });

  test("進行が対局を閉じたら、記録先を盤へ返す", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);

    await act(async () => {
      const closed = await current().session.closeSession();
      expect(closed.success).toBe(true);
    });

    expect(current().record.record?.holding).toBe(false);
  });

  test("書き込みが残ったまま対局を閉じたら、最後の中身を書いてから返す", async () => {
    mount(OTHER);
    await startRecorded();
    disk.hold = true;
    await decide(BLACK, "7g7f", 1_000);
    await finish();

    await act(async () => {
      const closed = await current().session.closeSession();
      expect(closed.success).toBe(true);
    });
    expect(current().record.record?.holding).toBe(true);

    await releaseWrites();

    expect(current().record.record?.holding).toBe(false);
    expect(disk.writes).toHaveLength(4);
    expect(lastWritten().moves).toHaveLength(3);
  });

  test("前の対局の最後の書き込みが返るまで、次の対局の記録を始めない", async () => {
    mount(OTHER);
    await startRecorded();
    disk.hold = true;
    await decide(BLACK, "7g7f", 1_000);
    await finish();

    const second = "g2" as GameId;
    tauri.startGame.mockResolvedValue(second);
    let starting: Promise<unknown> = Promise.resolve();
    await act(async () => {
      starting = current().record.startRecordedGame({ settings: SETTINGS }, NEXT_TARGET);
      await Promise.resolve();
    });
    expect(current().record.record).toMatchObject({ absPath: RECORD, holding: true });

    await releaseWrites();
    await act(async () => {
      await starting;
    });
    await releaseWrites();

    const paths = disk.writes.map((w) => w.path);
    expect(paths.lastIndexOf(RECORD)).toBeLessThan(paths.indexOf(NEXT_RECORD));
    expect(lastWritten().moves).toHaveLength(3);
    expect(current().record.record).toMatchObject({ absPath: NEXT_RECORD, holding: true });
  });

  test("進行に断られたら理由を返し、走っている対局の記録を続ける", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);

    let refusal: unknown = null;
    await act(async () => {
      refusal = await current().record.startRecordedGame({ settings: SETTINGS }, NEXT_TARGET);
    });
    await decide(WHITE, "3c3d", 1_000);

    expect(refusal).toEqual({ refusal: "held", undiscardedPath: null });
    expect(current().record.record).toMatchObject({ absPath: RECORD, holding: true });
    expect(lastWritten().moves).toHaveLength(3);
    expect(disk.writes.some((w) => w.path.startsWith("/w/別/"))).toBe(false);
  });

  test("前の対局が残っていても、新しい対局の手だけを書く", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish();

    const second = "g2" as GameId;
    tauri.startGame.mockResolvedValue(second);
    await startRecorded(NEXT_TARGET);
    await decide(BLACK, "2g2f", 1_000, second);

    const written = lastWrittenTo(NEXT_RECORD);
    expect(written.moves).toHaveLength(2);
    expect(written.moves[1]).toMatchObject({ move: { from: { x: 2, y: 7 } } });
  });
});

describe("棋譜を作っている間に、もう一度押す", () => {
  test("前の記録の棋譜を作っている間は断り、棋譜を増やさない", async () => {
    mount(OTHER);
    disk.hold = true;
    let first: Promise<unknown> = Promise.resolve();
    await act(async () => {
      first = current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    let second: unknown = null;
    await act(async () => {
      second = await current().record.startRecordedGame({ settings: SETTINGS }, NEXT_TARGET);
    });
    await releaseWrites();
    await act(async () => {
      await first;
    });

    expect(second).toEqual({ refusal: "recording", undiscardedPath: null });
    expect([...tree.existing]).toEqual([RECORD]);
    expect(tauri.startGame).toHaveBeenCalledTimes(1);
  });

  test("前の対局の最後の書き込みを待っている間に2回押しても、1本だけ始める", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    disk.hold = true;
    await finish();

    const second = "g2" as GameId;
    tauri.startGame.mockResolvedValue(second);
    let a: Promise<unknown> = Promise.resolve();
    let b: Promise<unknown> = Promise.resolve();
    await act(async () => {
      a = current().record.startRecordedGame({ settings: SETTINGS }, NEXT_TARGET);
      b = current().record.startRecordedGame({ settings: SETTINGS }, NEXT_TARGET);
      await Promise.resolve();
    });
    await releaseWrites();
    let results: unknown[] = [];
    await act(async () => {
      results = await Promise.all([a, b]);
    });
    await releaseWrites();

    expect(results).toEqual([null, { refusal: "recording", undiscardedPath: null }]);
    expect(tauri.startGame).toHaveBeenCalledTimes(2);
    expect([...tree.existing]).toEqual([RECORD, NEXT_RECORD]);
  });

  test("作った後に進行に断られ、棋譜を消せなかったら、そのパスを返す", async () => {
    mount(OTHER);
    tree.failDiscard = "permission_denied";
    disk.hold = true;
    let pressed: Promise<unknown> = Promise.resolve();
    await act(async () => {
      pressed = current().record.startRecordedGame({ settings: SETTINGS }, TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    tauri.startGame.mockReturnValueOnce(new Promise<GameId>(() => {}));
    await act(async () => {
      void current().session.start({ settings: SETTINGS });
      await Promise.resolve();
    });

    let result: unknown = null;
    await releaseWrites();
    await act(async () => {
      result = await pressed;
    });

    expect(result).toEqual({ refusal: "held", undiscardedPath: RECORD });
    expect(tree.discarded).toEqual([{ absPath: RECORD, returnTo: null }]);
  });
});

describe("盤が記録先を開いているとき", () => {
  test("書いた中身を盤に出し、盤は保存しない", async () => {
    mount(RECORD);
    await startRecorded();

    await decide(BLACK, "7g7f", 3_000);

    const { board } = current();
    expect(board.view.totalMoves).toBe(1);
    expect(board.state.cursor?.tesuu).toBe(1);
    expect(board.state.jkf?.moves[1]).toMatchObject({ time: { now: { s: 3 } } });
    expect(boardSave).not.toHaveBeenCalled();
  });

  test("遡って見ている盤は、手が増えても留まる", async () => {
    mount(RECORD);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await decide(WHITE, "3c3d", 1_000);
    act(() => {
      current().board.goToIndex(1);
    });

    await decide(BLACK, "2g2f", 1_000);

    expect(current().board.state.cursor?.tesuu).toBe(1);
    expect(current().board.view.totalMoves).toBe(3);
  });

  test("記録先を載せ直した盤には、書き手の中身を出し直して先端へ着ける", async () => {
    mount(RECORD);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await decide(WHITE, "3c3d", 1_000);

    const stale = lastWritten().moves.slice(0, 2);
    await openOnBoard(RECORD, { header: {}, moves: stale } as JKFData);

    expect(current().board.view.totalMoves).toBe(2);
    expect(current().board.state.cursor?.tesuu).toBe(2);
  });
});

describe("記録と対局の行き違い", () => {
  const fail = async () => {
    tauri.startGame.mockRejectedValueOnce(new Error("起動しない"));
    await act(async () => {
      await current().session.start({ settings: SETTINGS });
    });
  };

  test("作った棋譜は、読み直しを強いずに盤で開き、人が指す側を伝える", async () => {
    mount(OTHER);
    await startRecorded();

    expect(tree.selected).toEqual([RECORD]);
    expect(tree.forced).toEqual([false]);
    expect(current().record.record?.humanSides).toEqual([BLACK]);
  });

  test("対局の途中で書けなかったら、次の手を待たずに理由を伝える", async () => {
    mount(OTHER);
    await startRecorded();
    disk.failNext = "書けません";
    await emit({
      type: "moveDecided",
      gameId: GAME_ID,
      side: BLACK,
      usiMove: "7g7f",
      elapsedMs: 1_000,
      clocks: CLOCKS,
    });

    expect(current().record.record).toMatchObject({ failure: "書けません", rewrites: true });
  });

  test("一覧に載る前に終局して記録先を盤へ返していたら、盤で開かない", async () => {
    let listed = () => {};
    tree.listed = () => new Promise<void>((resolve) => (listed = resolve));
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish();
    expect(current().record.record?.holding).toBe(false);

    await act(async () => listed());

    expect(tree.selected).toEqual([]);
  });

  test("始められず棋譜を消している間に一覧に載っても、盤で開かない。消すのは1度だけ", async () => {
    let listed = () => {};
    let discarded = () => {};
    tree.listed = () => new Promise<void>((resolve) => (listed = resolve));
    tree.discardDone = () => new Promise<void>((resolve) => (discarded = resolve));
    mount(OTHER);
    tauri.startGame.mockRejectedValueOnce(new Error("起動しない"));
    await startRecorded();
    await act(async () => listed());
    await fail();

    expect(tree.selected).toEqual([]);
    expect(tree.discarded).toHaveLength(1);
    await act(async () => discarded());
    expect(current().record.record).toMatchObject({ absPath: null, holding: false });
  });

  test("記録し終えた棋譜は、後の対局が始められなくても消さない", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish();
    await fail();

    expect(tree.discarded).toEqual([]);
    expect([...tree.existing]).toEqual([RECORD]);
  });

  test("棋譜を作っている間に前の対局が閉じても、作りかけの記録を捨てない", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish();

    disk.hold = true;
    let starting: Promise<unknown> = Promise.resolve();
    await act(async () => {
      starting = current().record.startRecordedGame({ settings: SETTINGS }, NEXT_TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await current().session.closeSession();
    });
    expect(current().record.record).toMatchObject({ creating: true, holding: true });

    await releaseWrites();
    await act(async () => {
      await starting;
    });
    expect(current().record.record).toMatchObject({ absPath: NEXT_RECORD, holding: true });
  });

  test("作った後に進行に断られたら、前の対局の記録へ戻す", async () => {
    mount(OTHER);
    await startRecorded();
    await decide(BLACK, "7g7f", 1_000);
    await finish();

    disk.hold = true;
    let pressed: Promise<unknown> = Promise.resolve();
    await act(async () => {
      pressed = current().record.startRecordedGame({ settings: SETTINGS }, NEXT_TARGET);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    tauri.startGame.mockReturnValueOnce(new Promise<GameId>(() => {}));
    await act(async () => {
      void current().session.start({ settings: SETTINGS });
      await Promise.resolve();
    });
    await releaseWrites();
    await act(async () => {
      await pressed;
    });

    expect(current().record.record).toMatchObject({ absPath: RECORD, holding: false });
    expect([...tree.existing]).toEqual([RECORD]);
  });
});
