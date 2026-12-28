// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";

const passthrough = (name: string) => ({
  [name]: ({ children }: { children?: ReactNode }) => <>{children}</>,
});

vi.mock("@/app/providers/gates/FileTreeRootGate", () => passthrough("FileTreeRootGate"));
vi.mock(
  "@/app/providers/gates/GameMoveGate",
  () =>
    ({
      GameMoveGate: ({ children }: { children: ReactNode }) => <>{children}</>,
    }) satisfies typeof import("@/app/providers/gates/GameMoveGate"),
);
vi.mock("@/app/providers/gates/SearchRootGate", () => passthrough("SearchRootGate"));
vi.mock("@/app/providers/gates/MateSearchGate", () => {
  const mocked = {
    MateSearchGate: ({ children }: { children: ReactNode }) => <>{children}</>,
  };
  return mocked satisfies typeof import("@/app/providers/gates/MateSearchGate");
});
vi.mock("@/app/providers/gates/BookPositionGate", () => passthrough("BookPositionGate"));
vi.mock("@/app/providers/gates/EngineRuntimeGate", () => passthrough("EngineRuntimeGate"));
vi.mock("@/app/providers/gates/AnalysisPositionGate", () => passthrough("AnalysisPositionGate"));
vi.mock("@/app/providers/gates/GameSessionRulingGate", () => passthrough("GameSessionRulingGate"));
vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    GameRecordProvider: (({ children }: { children: ReactNode }) => (
      <>{children}</>
    )) as unknown as typeof actual.GameRecordProvider,
    useGameRecord: () => ({ record: null, startRecordedGame: () => Promise.resolve(null) }),
  };
  return mocked satisfies typeof import("@/features/game-record");
});
vi.mock("@/entities/engine-presets/model/provider", () => passthrough("EnginePresetsProvider"));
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

  test("エンジンの失敗を届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(engineFailureBridge).toHaveBeenCalled();
  });

  test("プリセットのファイルを届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(presetsFileBridge).toHaveBeenCalled();
  });

  test("起動の警告を届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(engineStartWarningBridge).toHaveBeenCalled();
  });

  test("監視の具合を届ける橋を載せる", () => {
    render(
      <RuntimeProviders>
        <div />
      </RuntimeProviders>,
    );

    expect(workspaceWatchBridge).toHaveBeenCalled();
  });
});
