// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createContext, useContext, type ReactNode } from "react";

import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import { NotificationProvider } from "@/shared/lib/notification/provider";

const seen: Record<string, Record<string, unknown>> = {};

const Inside = createContext<string | null>(null);

const placedIn: Record<string, string | null> = {};

function recorder(name: string) {
  return ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => {
    seen[name] = props;
    return (
      <div data-testid={name}>
        <Inside.Provider value={name}>{children}</Inside.Provider>
      </div>
    );
  };
}

function placedBridge(name: string) {
  return () => {
    placedIn[name] = useContext(Inside);
    return null;
  };
}

let config: { root_dir: string | null } | null = null;
let tree: { activeKifuPath: string | null; kifuFormat: KifuFormat | null } = {
  activeKifuPath: null,
  kifuFormat: null,
};
let currentSfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
let inTrial = false;
let presets: { runtimeConfig: unknown; selectedPreset: unknown } = {
  runtimeConfig: null,
  selectedPreset: null,
};
const saveKifuToFile = vi.fn();
const moveGate = { name: "moveGate" };
const gateRecordPaths: (string | null)[] = [];
let record: { absPath: string; holding: boolean; humanSides: string[] } | null = null;
let sessionKind = "idle";
const ruling = { name: "ruling" };

vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => ({ config })) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});
vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  const mocked = {
    ...actual,
    FileTreeProvider: recorder("FileTreeProvider") as unknown as typeof actual.FileTreeProvider,
    useFileTree: (() => tree) as unknown as typeof actual.useFileTree,
  };
  return mocked satisfies typeof import("@/entities/file-tree");
});
vi.mock("@/entities/search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/search")>();
  const mocked = {
    ...actual,
    PositionSearchProvider: recorder(
      "PositionSearchProvider",
    ) as unknown as typeof actual.PositionSearchProvider,
  };
  return mocked satisfies typeof import("@/entities/search");
});
vi.mock("@/entities/book", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/book")>();
  const mocked = {
    ...actual,
    BookProvider: recorder("BookProvider") as unknown as typeof actual.BookProvider,
  };
  return mocked satisfies typeof import("@/entities/book");
});
vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = {
    ...actual,
    GameProvider: recorder("GameProvider") as unknown as typeof actual.GameProvider,
    useGame: (() => ({ view: { currentSfen } })) as unknown as typeof actual.useGame,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: inTrial }),
  };
  return mocked satisfies typeof import("@/entities/game");
});
vi.mock("@/entities/kifu/api/write", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/kifu/api/write")>();
  const mocked = {
    ...actual,
    saveKifuToFile: saveKifuToFile as unknown as typeof actual.saveKifuToFile,
  };
  return mocked satisfies typeof import("@/entities/kifu/api/write");
});
vi.mock(
  "@/app/providers/bridges/GameFileTreeBridge",
  () =>
    ({
      GameFileTreeBridge: placedBridge("GameFileTreeBridge"),
    }) satisfies typeof import("@/app/providers/bridges/GameFileTreeBridge"),
);
vi.mock("@/features/game-move", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-move")>();
  const mocked = {
    ...actual,
    useGameMoveGate: ((recordPath: string | null) => {
      gateRecordPaths.push(recordPath);
      return moveGate;
    }) as unknown as typeof actual.useGameMoveGate,
  };
  return mocked satisfies typeof import("@/features/game-move");
});
vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    useGameRecord: (() => ({ record })) as unknown as typeof actual.useGameRecord,
    GameRecordBridge: placedBridge("GameRecordBridge"),
  };
  return mocked satisfies typeof import("@/features/game-record");
});
vi.mock("@/entities/engine-presets/model/useEnginePresets", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/entities/engine-presets/model/useEnginePresets")>();
  const mocked = {
    ...actual,
    useEnginePresets: (() => presets) as unknown as typeof actual.useEnginePresets,
  };
  return mocked satisfies typeof import("@/entities/engine-presets/model/useEnginePresets");
});
vi.mock("@/entities/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/engine")>();
  const mocked = {
    ...actual,
    EngineProvider: recorder("EngineProvider") as unknown as typeof actual.EngineProvider,
  };
  return mocked satisfies typeof import("@/entities/engine");
});
vi.mock("@/entities/analysis", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/analysis")>();
  const mocked = {
    ...actual,
    AnalysisProvider: recorder("AnalysisProvider") as unknown as typeof actual.AnalysisProvider,
  };
  return mocked satisfies typeof import("@/entities/analysis");
});
vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    GameSessionProvider: recorder(
      "GameSessionProvider",
    ) as unknown as typeof actual.GameSessionProvider,
    useGameSession: (() => ({
      view: { kind: sessionKind },
    })) as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});
vi.mock("@/features/game-ruling", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-ruling")>();
  const mocked = {
    ...actual,
    useGameRuling: (() => ruling) as unknown as typeof actual.useGameRuling,
  };
  return mocked satisfies typeof import("@/features/game-ruling");
});

const { FileTreeRootGate } = await import("@/app/providers/gates/FileTreeRootGate");
const { SearchRootGate } = await import("@/app/providers/gates/SearchRootGate");
const { BookPositionGate } = await import("@/app/providers/gates/BookPositionGate");
const { GamePersistenceGate } = await import("@/app/providers/gates/GamePersistenceGate");
const { GameMoveGate } = await import("@/app/providers/gates/GameMoveGate");
const { EngineRuntimeGate } = await import("@/app/providers/gates/EngineRuntimeGate");
const { AnalysisPositionGate } = await import("@/app/providers/gates/AnalysisPositionGate");
const { GameSessionRulingGate } = await import("@/app/providers/gates/GameSessionRulingGate");

const child = <span data-testid="child" />;

beforeEach(() => {
  for (const key of Object.keys(seen)) delete seen[key];
  for (const key of Object.keys(placedIn)) delete placedIn[key];
  config = null;
  tree = { activeKifuPath: null, kifuFormat: null };
  presets = { runtimeConfig: null, selectedPreset: null };
  saveKifuToFile.mockReset();
  gateRecordPaths.length = 0;
  record = null;
  sessionKind = "idle";
});
afterEach(cleanup);

describe("ワークスペースのルートを渡すラッパー", () => {
  test.each([
    ["FileTreeRootGate", FileTreeRootGate, "FileTreeProvider"],
    ["SearchRootGate", SearchRootGate, "PositionSearchProvider"],
  ] as const)("%s は設定のルートを渡し、子を描く", (_, Gate, provider) => {
    config = { root_dir: "/ws" };
    render(<Gate>{child}</Gate>);

    expect(seen[provider]).toEqual({ rootDir: "/ws" });
    expect(screen.getByTestId(provider).contains(screen.getByTestId("child"))).toBe(true);
  });

  test.each([
    ["FileTreeRootGate", FileTreeRootGate, "FileTreeProvider"],
    ["SearchRootGate", SearchRootGate, "PositionSearchProvider"],
  ] as const)("%s は設定が読めていなければ null を渡す", (_, Gate, provider) => {
    render(<Gate>{child}</Gate>);

    expect(seen[provider]).toEqual({ rootDir: null });
  });

  test("ルートの欄が空なら null を渡す", () => {
    config = { root_dir: null };
    render(<FileTreeRootGate>{child}</FileTreeRootGate>);

    expect(seen.FileTreeProvider).toEqual({ rootDir: null });
  });
});

describe("盤の局面を定跡へ渡すラッパー", () => {
  test("いまの局面を渡し、子を描く", () => {
    currentSfen = "9/9/9/9/9/9/9/9/9 b - 1";
    render(<BookPositionGate>{child}</BookPositionGate>);

    expect(seen.BookProvider).toEqual({ currentSfen: "9/9/9/9/9/9/9/9/9 b - 1" });
    expect(screen.getByTestId("BookProvider").contains(screen.getByTestId("child"))).toBe(true);
  });
});

describe("盤の保存先を渡すラッパー", () => {
  test("開いている棋譜が無ければ保存先を渡さない", () => {
    tree = { activeKifuPath: null, kifuFormat: "kif" };
    render(<GamePersistenceGate>{child}</GamePersistenceGate>, { wrapper: NotificationProvider });

    expect(seen.GameProvider.persistence).toBeUndefined();
  });

  test("形式が分からなければ保存先を渡さない", () => {
    tree = { activeKifuPath: "/ws/a.kif", kifuFormat: null };
    render(<GamePersistenceGate>{child}</GamePersistenceGate>, { wrapper: NotificationProvider });

    expect(seen.GameProvider.persistence).toBeUndefined();
  });

  test("開いている棋譜のパスと形式で書く", () => {
    tree = { activeKifuPath: "/ws/a.ki2", kifuFormat: "ki2" };
    render(<GamePersistenceGate>{child}</GamePersistenceGate>, { wrapper: NotificationProvider });

    const persistence = seen.GameProvider.persistence as {
      absPath: string;
      save: (jkf: JKFData) => unknown;
    };
    expect(persistence.absPath).toBe("/ws/a.ki2");

    const jkf = { header: {}, moves: [{}] } as JKFData;
    persistence.save(jkf);
    expect(saveKifuToFile).toHaveBeenCalledWith(jkf, "/ws/a.ki2", "ki2");
  });

  test("パスと形式が変わらなければ、同じ保存先を渡し続ける", () => {
    tree = { activeKifuPath: "/ws/a.kif", kifuFormat: "kif" };
    const view = render(<GamePersistenceGate>{child}</GamePersistenceGate>, {
      wrapper: NotificationProvider,
    });
    const first = seen.GameProvider.persistence;

    view.rerender(<GamePersistenceGate>{child}</GamePersistenceGate>);

    expect(seen.GameProvider.persistence).toBe(first);
  });

  test("記録先を開いている間は、書かずに断る", async () => {
    tree = { activeKifuPath: "/ws/game.kif", kifuFormat: "kif" };
    render(<GamePersistenceGate recordPath="/ws/game.kif">{child}</GamePersistenceGate>, {
      wrapper: NotificationProvider,
    });

    const persistence = seen.GameProvider.persistence as {
      save: (jkf: JKFData) => Promise<{ success: boolean; error?: string }>;
    };
    await expect(persistence.save({ header: {}, moves: [{}] } as JKFData)).resolves.toEqual({
      success: false,
      error:
        "対局中の棋譜は、編集・名前の変更・移動・削除ができません。対局を終えてからにしてください。",
    });
    expect(saveKifuToFile).not.toHaveBeenCalled();
  });

  test("記録先でない棋譜は普段どおり書く", () => {
    tree = { activeKifuPath: "/ws/a.kif", kifuFormat: "kif" };
    render(<GamePersistenceGate recordPath="/ws/game.kif">{child}</GamePersistenceGate>, {
      wrapper: NotificationProvider,
    });

    const persistence = seen.GameProvider.persistence as { save: (jkf: JKFData) => unknown };
    const jkf = { header: {}, moves: [{}] } as JKFData;
    persistence.save(jkf);
    expect(saveKifuToFile).toHaveBeenCalledWith(jkf, "/ws/a.kif", "kif");
  });

  test("記録先を開いている間だけ、受け取った隠す行を盤へ渡す", () => {
    const hide = (line: string) => line.startsWith("*対局");
    tree = { activeKifuPath: "/ws/game.kif", kifuFormat: "kif" };
    const view = render(
      <GamePersistenceGate recordPath="/ws/game.kif" hideRecordCommentLine={hide}>
        {child}
      </GamePersistenceGate>,
      { wrapper: NotificationProvider },
    );
    expect(seen.GameProvider.hideCommentLine).toBe(hide);

    tree = { activeKifuPath: "/ws/a.kif", kifuFormat: "kif" };
    view.rerender(
      <GamePersistenceGate recordPath="/ws/game.kif" hideRecordCommentLine={hide}>
        {child}
      </GamePersistenceGate>,
    );
    expect(seen.GameProvider.hideCommentLine).toBeUndefined();
  });

  test("着手の門は受け取ったものをそのまま渡す", () => {
    render(<GamePersistenceGate moveGate={moveGate as never}>{child}</GamePersistenceGate>, {
      wrapper: NotificationProvider,
    });

    expect(seen.GameProvider.moveGate).toBe(moveGate);
  });

  test("盤とツリーを繋ぐ橋を、盤の内側に載せる", () => {
    render(<GamePersistenceGate>{child}</GamePersistenceGate>, { wrapper: NotificationProvider });

    expect(placedIn.GameFileTreeBridge).toBe("GameProvider");
    expect(screen.getByTestId("GameProvider").contains(screen.getByTestId("child"))).toBe(true);
  });
});

describe("対局の着手と記録先を盤へ渡すラッパー", () => {
  test("対局から組んだ門を盤へ渡し、記録の中身を盤に出す橋を盤の内側に載せる", () => {
    render(<GameMoveGate>{child}</GameMoveGate>, { wrapper: NotificationProvider });

    expect(seen.GameProvider.moveGate).toBe(moveGate);
    expect(placedIn.GameRecordBridge).toBe("GameProvider");
    expect(screen.getByTestId("GameProvider").contains(screen.getByTestId("child"))).toBe(true);
  });

  test("書き手が持っている記録先を、門と保存先へ渡す", async () => {
    record = { absPath: "/ws/game.kif", holding: true, humanSides: ["black"] };
    tree = { activeKifuPath: "/ws/game.kif", kifuFormat: "kif" };
    render(<GameMoveGate>{child}</GameMoveGate>, { wrapper: NotificationProvider });

    expect(gateRecordPaths[gateRecordPaths.length - 1]).toBe("/ws/game.kif");
    const persistence = seen.GameProvider.persistence as {
      save: (jkf: JKFData) => Promise<{ success: boolean }>;
    };
    await expect(persistence.save({ header: {}, moves: [{}] } as JKFData)).resolves.toMatchObject({
      success: false,
    });
    expect(saveKifuToFile).not.toHaveBeenCalled();
  });

  test("書き手が盤へ返した記録先は、門にも保存先にも渡さない", () => {
    record = { absPath: "/ws/game.kif", holding: false, humanSides: ["black"] };
    tree = { activeKifuPath: "/ws/game.kif", kifuFormat: "kif" };
    render(<GameMoveGate>{child}</GameMoveGate>, { wrapper: NotificationProvider });

    expect(gateRecordPaths[gateRecordPaths.length - 1]).toBeNull();
    const persistence = seen.GameProvider.persistence as { save: (jkf: JKFData) => unknown };
    persistence.save({ header: {}, moves: [{}] } as JKFData);
    expect(saveKifuToFile).toHaveBeenCalled();
  });
});

describe("プリセットをエンジンへ渡すラッパー", () => {
  test("何も選んでいなければ、起動するものも未設定も無い", () => {
    render(<EngineRuntimeGate>{child}</EngineRuntimeGate>);

    expect(seen.EngineProvider).toEqual({ desiredRuntime: null, presetIncomplete: false });
  });

  test("選んだプリセットが起動の形に組めていれば、それを渡す", () => {
    const runtimeConfig = { enginePath: "/e" };
    presets = { runtimeConfig, selectedPreset: { id: "p" } };
    render(<EngineRuntimeGate>{child}</EngineRuntimeGate>);

    expect(seen.EngineProvider).toEqual({ desiredRuntime: runtimeConfig, presetIncomplete: false });
  });

  test("選んだプリセットが組めていなければ、未設定と伝える", () => {
    presets = { runtimeConfig: null, selectedPreset: { id: "p" } };
    render(<EngineRuntimeGate>{child}</EngineRuntimeGate>);

    expect(seen.EngineProvider).toEqual({ desiredRuntime: null, presetIncomplete: true });
  });

  test("起動の形が undefined でも null に揃えて渡す", () => {
    presets = { runtimeConfig: undefined, selectedPreset: null };
    render(<EngineRuntimeGate>{child}</EngineRuntimeGate>);

    expect(seen.EngineProvider).toEqual({ desiredRuntime: null, presetIncomplete: false });
    expect(screen.getByTestId("EngineProvider").contains(screen.getByTestId("child"))).toBe(true);
  });
});

describe("下の provider へ部品を注入するラッパー", () => {
  test("盤の現局面を検討へ渡す", () => {
    currentSfen = "9/9/9/9/9/9/9/9/9 b - 1";
    render(<AnalysisPositionGate>{child}</AnalysisPositionGate>);

    expect(seen.AnalysisProvider).toEqual({ currentSfen: "9/9/9/9/9/9/9/9/9 b - 1" });
    expect(screen.getByTestId("AnalysisProvider").contains(screen.getByTestId("child"))).toBe(true);
  });

  test("検討盤の反則の局面は検討へ渡さない（trial-board.md の AC-T15）", () => {
    currentSfen = "lnsgkgsnl/1r5b1/ppppppppp/9/2P6/9/P1PPPPPPP/1B5R1/LNSGKGSNL b - 1";
    inTrial = true;
    render(<AnalysisPositionGate>{child}</AnalysisPositionGate>);
    inTrial = false;

    expect(seen.AnalysisProvider).toEqual({ currentSfen: null });
  });

  test("終局の裁定を対局へ渡す", () => {
    render(<GameSessionRulingGate>{child}</GameSessionRulingGate>);

    expect(seen.GameSessionProvider).toEqual({ ruling });
    expect(screen.getByTestId("GameSessionProvider").contains(screen.getByTestId("child"))).toBe(
      true,
    );
  });
});

describe("対局の読み筋のコメントを盤の画面から隠す", () => {
  function hiddenLineWith(humanSides: string[], kind: string) {
    record = { absPath: "/ws/game.kif", holding: true, humanSides };
    tree = { activeKifuPath: "/ws/game.kif", kifuFormat: "kif" };
    sessionKind = kind;
    render(<GameMoveGate>{child}</GameMoveGate>, { wrapper: NotificationProvider });
    return seen.GameProvider.hideCommentLine as ((line: string) => boolean) | undefined;
  }

  test("人対エンジンの対局が live の間は、書き手の行を隠す", () => {
    const hide = hiddenLineWith(["white"], "live");

    expect(hide?.("*対局 評価値 41")).toBe(true);
    expect(hide?.("自分のメモ")).toBe(false);
  });

  test.each([
    ["終局した", ["black"], "over"],
    ["始まりきる前", ["black"], "starting"],
    ["エンジン同士", [], "live"],
    ["人対人", ["black", "white"], "live"],
  ])("%s対局では隠さない", (_, humanSides, kind) => {
    expect(hiddenLineWith(humanSides, kind)).toBeUndefined();
  });
});
