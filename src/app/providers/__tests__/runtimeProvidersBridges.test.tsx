// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * `RuntimeProviders` に載っている橋のうち、**外しても何も落ちないもの**
 * （`BoardOrientationBridge` / `EngineFailureBridge` / `EngineStartWarningBridge` / `PresetsFileBridge` /
 * `WorkspaceWatchBridge`）
 * が載っていること。
 * 型も通るしレンダも通る。起きるのは「棋譜を変えても向きが戻らない」
 * 「エンジンが起動できなくても画面に何も出ない」だけで、例外もエラー表示も出ない。
 *
 * ラッパーの形をしている `EngineRuntimeGate` / `AnalysisPositionGate` は対象外。
 * あちらは provider を張るので、外せば `useEngine` / `useAnalysis` が投げる。
 *
 * 見ているのは描かれることだけで、どこに載っているかではない。
 * `EngineFailureBridge` は `EngineProvider` の内側に居る必要があるが、
 * ここは `EngineRuntimeGate` を素通しに差し替えているので、外へ動かしても緑になる。
 *
 * 向きの橋が盤の中ではなくここに居る理由は
 * [BoardOrientationBridge](../bridges/BoardOrientationBridge.tsx) の doc にある。
 */

const passthrough = (name: string) => ({
  [name]: ({ children }: { children?: ReactNode }) => <>{children}</>,
});

vi.mock("@/app/providers/gates/FileTreeRootGate", () => passthrough("FileTreeRootGate"));
// 棋譜のラッパー。**`GamePersistenceGate` はここでは差し替えない** —— 張るのは
// この `GameMoveGate` の中なので、素通しにした時点で実物ごと描かれなくなる。
// 実物は `GameSessionProvider` の内側でしか組めない。
// `passthrough` を使わない —— 計算した鍵では、差し替える先の形と結び付かない
vi.mock(
  "@/app/providers/gates/GameMoveGate",
  () =>
    ({
      GameMoveGate: ({ children }: { children: ReactNode }) => <>{children}</>,
    }) satisfies typeof import("@/app/providers/gates/GameMoveGate"),
);
vi.mock("@/app/providers/gates/SearchRootGate", () => passthrough("SearchRootGate"));
// `GameMoveGate` を素通しにすると棋譜のラッパーごと消えるので、`useGame` を読むラッパーは張れない
vi.mock("@/app/providers/gates/MateSearchGate", () => {
  const mocked = {
    MateSearchGate: ({ children }: { children: ReactNode }) => <>{children}</>,
  };
  return mocked satisfies typeof import("@/app/providers/gates/MateSearchGate");
});
vi.mock("@/app/providers/gates/BookPositionGate", () => passthrough("BookPositionGate"));
vi.mock("@/app/providers/gates/EngineRuntimeGate", () => passthrough("EngineRuntimeGate"));
vi.mock("@/app/providers/gates/AnalysisPositionGate", () => passthrough("AnalysisPositionGate"));
// 対局の進行もラッパーの形。実物は mount した瞬間に Tauri の `listen` を呼ぶ
vi.mock("@/app/providers/gates/GameSessionRulingGate", () => passthrough("GameSessionRulingGate"));
// 記録の書き手は進行を読むので、進行を素通しにしたここでは組めない
vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    GameRecordProvider: (({ children }: { children: ReactNode }) => (
      <>{children}</>
    )) as unknown as typeof actual.GameRecordProvider,
    // 盤の向きの橋が記録先を読む。対局していない姿を返す
    useGameRecord: () => ({ record: null, startRecordedGame: () => Promise.resolve(null) }),
  };
  return mocked satisfies typeof import("@/features/game-record");
});
vi.mock("@/entities/engine-presets/model/provider", () => passthrough("EnginePresetsProvider"));
// 盤の向きの橋が対局の姿を読む。対局していない姿を返す
vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  return {
    ...actual,
    useGameSession: (() => ({
      view: { kind: "idle", eventsUnavailable: null },
    })) as unknown as typeof actual.useGameSession,
  } satisfies typeof import("@/entities/game-session");
});
vi.mock("@/entities/study-positions/model/provider", () => passthrough("StudyPositionsProvider"));

const resetOrientation = vi.fn();
const engineFailureBridge = vi.fn();
const presetsFileBridge = vi.fn();
const engineStartWarningBridge = vi.fn();
const workspaceWatchBridge = vi.fn();

// **中身は差し替える。** 実物は `EngineProvider` の中に居る前提なのに、
// このテストは `EngineRuntimeGate` を素通しに差し替えている。
// 実物のまま描くとprovider が無くて投げるので、載っているかだけを見る
vi.mock(
  "@/app/providers/bridges/AnalysisRefusalBridge",
  () =>
    ({
      AnalysisRefusalBridge: () => null,
    }) satisfies typeof import("@/app/providers/bridges/AnalysisRefusalBridge"),
);
vi.mock("@/app/providers/bridges/EngineFailureBridge", () => ({
  EngineFailureBridge: () => {
    engineFailureBridge();
    return null;
  },
}));

// 実物は `EngineProvider` の中に居る前提（ここでは素通しに差し替えている）
vi.mock(
  "@/app/providers/bridges/EngineStartWarningBridge",
  () =>
    ({
      EngineStartWarningBridge: () => {
        engineStartWarningBridge();
        return null;
      },
    }) satisfies typeof import("@/app/providers/bridges/EngineStartWarningBridge"),
);

// 同じく、実物は `EnginePresetsProvider` の中に居る前提（ここでは素通しに差し替えている）
vi.mock(
  "@/app/providers/bridges/PresetsFileBridge",
  () =>
    ({
      PresetsFileBridge: () => {
        presetsFileBridge();
        return null;
      },
    }) satisfies typeof import("@/app/providers/bridges/PresetsFileBridge"),
);

// 実物は `FileTreeProvider` の中に居る前提（ここでは `FileTreeRootGate` を中身だけ描く形に差し替えている）
vi.mock(
  "@/app/providers/bridges/WorkspaceWatchBridge",
  () =>
    ({
      WorkspaceWatchBridge: () => {
        workspaceWatchBridge();
        return null;
      },
    }) satisfies typeof import("@/app/providers/bridges/WorkspaceWatchBridge"),
);

// 向きを読む側はこの部分木に居ないので、落とす側だけを差し替える。
// 使わない exportを形だけ書くと、実物が変わっても気付けない
vi.mock("@/features/board-orientation", () => ({
  useResetOrientationOnKifuChange: () => resetOrientation(),
}));

const { RuntimeProviders } = await import("@/app/providers/RuntimeProviders");

afterEach(() => cleanup());

describe("RuntimeProviders", () => {
  test("盤の向きを落とす橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(resetOrientation).toHaveBeenCalled();
  });

  /**
   * エンジンの失敗を届ける橋（`failure-surfacing.md` の F-9）。
   * **`engine` の `state.error` に他の読み手は居ない**ので、外すと失敗は
   * どの画面にも出なくなる。
   */
  test("エンジンの失敗を届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(engineFailureBridge).toHaveBeenCalled();
  });

  /**
   * プリセットのファイルで起きたこと（移した・読めなかった・保存を断られた）を届ける橋。
   * **外すと、書けない状態で開いたことも保存を断られたことも画面に出ない**
   */
  test("プリセットのファイルを届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(presetsFileBridge).toHaveBeenCalled();
  });

  /** 起動で送らなかった設定を届ける橋。**外すと、定跡や評価関数が届いていないことが画面に出ない** */
  test("起動の警告を届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(engineStartWarningBridge).toHaveBeenCalled();
  });

  /** 監視が外の変化を拾えていないことを届ける橋。**外すと、外で足した棋譜が出ない理由が画面に出ない** */
  test("監視の具合を届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(workspaceWatchBridge).toHaveBeenCalled();
  });
});
