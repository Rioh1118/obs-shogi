// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createContext, useContext, type ReactNode } from "react";

/**
 * `RuntimeProviders` の入れ子の順と、橋がどの provider の内側に載るか。
 *
 * 順を入れ替えても型も描画も通る。変わるのは誰が誰を読めるかで、内側の provider が
 * 外側の値を読めなくなると、`use…` が投げるか、棋譜が入れ替わるたびに
 * 対局や定跡が unmount される。`runtimeProvidersBridges.test.tsx` は載っていることだけを見て、
 * 場所は見ない。ここは provider を全部差し替え、描かれたときに包んでいた provider の並びで順を読む。
 */

/** 外から順に、いま包んでいる provider の名前 */
const Layers = createContext<readonly string[]>([]);

function layer(name: string) {
  return ({ children }: { children?: ReactNode }) => {
    const outer = useContext(Layers);
    return <Layers.Provider value={[...outer, name]}>{children}</Layers.Provider>;
  };
}

/** 描かれたときに包んでいた provider。橋は `null` を返すので DOM では探せない */
const placed: Record<string, readonly string[]> = {};

function leaf(name: string) {
  return () => {
    placed[name] = useContext(Layers);
    return null;
  };
}

function Child() {
  placed.child = useContext(Layers);
  return null;
}

vi.mock(
  "@/app/providers/gates/FileTreeRootGate",
  () =>
    ({
      FileTreeRootGate: layer("FileTreeRootGate"),
    }) satisfies typeof import("@/app/providers/gates/FileTreeRootGate"),
);
vi.mock(
  "@/app/providers/gates/GameSessionRulingGate",
  () =>
    ({
      GameSessionRulingGate: layer("GameSessionRulingGate"),
    }) satisfies typeof import("@/app/providers/gates/GameSessionRulingGate"),
);
vi.mock("@/features/game-record", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game-record")>();
  const mocked = {
    ...actual,
    GameRecordProvider: layer("GameRecordProvider") as unknown as typeof actual.GameRecordProvider,
  };
  return mocked satisfies typeof import("@/features/game-record");
});
vi.mock(
  "@/app/providers/gates/GameMoveGate",
  () =>
    ({
      GameMoveGate: layer("GameMoveGate"),
    }) satisfies typeof import("@/app/providers/gates/GameMoveGate"),
);
vi.mock("@/entities/study-positions/model/provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/study-positions/model/provider")>();
  const mocked = {
    ...actual,
    StudyPositionsProvider: layer("StudyPositionsProvider"),
  };
  return mocked satisfies typeof import("@/entities/study-positions/model/provider");
});
vi.mock("@/entities/engine-presets/model/provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/engine-presets/model/provider")>();
  const mocked = {
    ...actual,
    EnginePresetsProvider: layer("EnginePresetsProvider"),
  };
  return mocked satisfies typeof import("@/entities/engine-presets/model/provider");
});
vi.mock(
  "@/app/providers/bridges/PresetsFileBridge",
  () =>
    ({
      PresetsFileBridge: leaf("PresetsFileBridge"),
    }) satisfies typeof import("@/app/providers/bridges/PresetsFileBridge"),
);
vi.mock(
  "@/app/providers/gates/EngineRuntimeGate",
  () =>
    ({
      EngineRuntimeGate: layer("EngineRuntimeGate"),
    }) satisfies typeof import("@/app/providers/gates/EngineRuntimeGate"),
);
vi.mock(
  "@/app/providers/bridges/EngineFailureBridge",
  () =>
    ({
      EngineFailureBridge: leaf("EngineFailureBridge"),
    }) satisfies typeof import("@/app/providers/bridges/EngineFailureBridge"),
);
vi.mock(
  "@/app/providers/bridges/EngineStartWarningBridge",
  () =>
    ({
      EngineStartWarningBridge: leaf("EngineStartWarningBridge"),
    }) satisfies typeof import("@/app/providers/bridges/EngineStartWarningBridge"),
);
vi.mock(
  "@/app/providers/gates/SearchRootGate",
  () =>
    ({
      SearchRootGate: layer("SearchRootGate"),
    }) satisfies typeof import("@/app/providers/gates/SearchRootGate"),
);
vi.mock(
  "@/app/providers/gates/AnalysisPositionGate",
  () =>
    ({
      AnalysisPositionGate: layer("AnalysisPositionGate"),
    }) satisfies typeof import("@/app/providers/gates/AnalysisPositionGate"),
);
vi.mock(
  "@/app/providers/bridges/AnalysisRefusalBridge",
  () =>
    ({
      AnalysisRefusalBridge: leaf("AnalysisRefusalBridge"),
    }) satisfies typeof import("@/app/providers/bridges/AnalysisRefusalBridge"),
);
vi.mock(
  "@/app/providers/bridges/BoardOrientationBridge",
  () =>
    ({
      BoardOrientationBridge: leaf("BoardOrientationBridge"),
    }) satisfies typeof import("@/app/providers/bridges/BoardOrientationBridge"),
);
vi.mock(
  "@/app/providers/bridges/WorkspaceWatchBridge",
  () =>
    ({
      WorkspaceWatchBridge: leaf("WorkspaceWatchBridge"),
    }) satisfies typeof import("@/app/providers/bridges/WorkspaceWatchBridge"),
);
vi.mock(
  "@/app/providers/gates/MateSearchGate",
  () =>
    ({
      MateSearchGate: layer("MateSearchGate"),
    }) satisfies typeof import("@/app/providers/gates/MateSearchGate"),
);
vi.mock(
  "@/app/providers/gates/BookPositionGate",
  () =>
    ({
      BookPositionGate: layer("BookPositionGate"),
    }) satisfies typeof import("@/app/providers/gates/BookPositionGate"),
);

const { RuntimeProviders } = await import("@/app/providers/RuntimeProviders");

function layersAround(name: string): readonly string[] {
  const found = placed[name];
  if (!found) throw new Error(`${name} が載っていない`);
  return found;
}

afterEach(() => {
  for (const key of Object.keys(placed)) delete placed[key];
  cleanup();
});

describe("RuntimeProviders の入れ子", () => {
  test("provider は外からこの順に重なり、中身はいちばん内側に入る", () => {
    render(
      <RuntimeProviders>
        <Child />
      </RuntimeProviders>,
    );

    expect(layersAround("child")).toEqual([
      "FileTreeRootGate",
      "GameSessionRulingGate",
      "GameRecordProvider",
      "GameMoveGate",
      "StudyPositionsProvider",
      "EnginePresetsProvider",
      "EngineRuntimeGate",
      "SearchRootGate",
      "AnalysisPositionGate",
      "MateSearchGate",
      "BookPositionGate",
    ]);
  });

  test.each([
    ["WorkspaceWatchBridge", "FileTreeRootGate"],
    ["PresetsFileBridge", "EnginePresetsProvider"],
    ["EngineFailureBridge", "EngineRuntimeGate"],
    ["EngineStartWarningBridge", "EngineRuntimeGate"],
    ["AnalysisRefusalBridge", "AnalysisPositionGate"],
    ["BoardOrientationBridge", "AnalysisPositionGate"],
  ])("%s は %s のすぐ内側に載る", (name, parent) => {
    render(
      <RuntimeProviders>
        <Child />
      </RuntimeProviders>,
    );

    const around = layersAround(name);
    expect(around[around.length - 1]).toBe(parent);
  });
});
