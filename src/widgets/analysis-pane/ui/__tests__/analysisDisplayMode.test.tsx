// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createCandidateCache } from "@/entities/analysis/lib/candidateCache";
import type { AnalysisCandidate } from "@/entities/engine";

/**
 * 候補手の表示モード（`docs/state-transitions/dock-tabs.md` の D3）。
 *
 * 見るのは、設定の綴りから出る形が決まることと、どちらの見せ方でも最善手が
 * 別の箱に出ないこと。選ばせる場所は設定「表示」にあり、そちらは
 * `features/settings/ui/tabs/__tests__/displayTab.test.tsx` が見る。
 *
 * 解析の実行状態を動かさないこと（不変条件1）は `analysisControlsLifetime.test.tsx` が見る。
 */
const INITIAL_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

const analysis = {
  state: {
    isAnalyzing: true,
    analyzedSfen: INITIAL_SFEN as string | null,
    candidates: [
      {
        rank: 1,
        first_move: "7g7f",
        pv_line: ["7g7f"],
        evaluation: { value: 52, kind: "Centipawn" },
      },
      {
        rank: 2,
        first_move: "2g2f",
        pv_line: ["2g2f"],
        evaluation: { value: 31, kind: "Centipawn" },
      },
    ] as AnalysisCandidate[],
  },
  candidateCache: createCandidateCache(),
  startAnalysis: vi.fn(),
  stopAnalysis: vi.fn(),
};

const saved = { mode: null as string | null };
const setDisplayConfig = vi.fn(async (patch: { analysis_display_mode?: string | null }) => {
  if (patch.analysis_display_mode !== undefined) saved.mode = patch.analysis_display_mode ?? null;
  return { success: true as const, data: undefined };
});

vi.mock("@/entities/mate-search/model/useMateSearch", () => {
  // 詰み探索をしていない画面。表を持つ間の出し方は `mateSearchPane.test.tsx` が見る
  const mocked = {
    useMateSearch: () => ({
      state: { phase: "closed" as const },
      ownsTable: false,
      availability: "unset" as const,
      toggle: async () => {},
      dismiss: () => {},
    }),
  };
  return mocked satisfies typeof import("@/entities/mate-search/model/useMateSearch");
});
vi.mock("@/entities/analysis", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/analysis")>()),
  useAnalysis: () => analysis,
}));
vi.mock(
  "@/widgets/analysis-pane/lib/useEngineStatus",
  () =>
    ({
      useEngineStatus: () => (analysis.state.isAnalyzing ? "analyzing" : "standing-by"),
    }) satisfies typeof import("@/widgets/analysis-pane/lib/useEngineStatus"),
);
vi.mock("@/entities/game", () => {
  const mocked = {
    useGame: () => ({
      state: { cursor: { tesuuPointer: "0,[]" } },
      view: { currentSfen: INITIAL_SFEN, currentTurn: Color.Black },
    }),
  };
  return {
    ...mocked,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
});
vi.mock("@/entities/file-tree", () => ({ useFileTree: () => ({ selectedNode: { id: "f" } }) }));
vi.mock("@/entities/engine-presets/model/useEnginePresets", () => ({
  useEnginePresets: () => ({ state: { selectedPresetId: "p" } }),
}));
vi.mock("@/entities/study-positions/model/useStudyPositions", () => ({
  useStudyPositions: () => ({ findBySfen: () => null }),
}));
vi.mock("@/features/board-orientation", () => ({
  useBoardOrientation: () => ({ isGotePov: false, toggle: vi.fn() }),
}));
vi.mock("@/features/settings/model/useOpenSettings", () => ({ useOpenSettings: () => vi.fn() }));
vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({
    config: { analysis_display_mode: saved.mode },
    setDisplayConfig,
  }),
}));

const { default: AnalysisPane } = await import("@/widgets/analysis-pane/ui/AnalysisPane");

function mount() {
  return render(
    <MemoryRouter>
      <AnalysisPane />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  saved.mode = null;
  setDisplayConfig.mockClear();
});

afterEach(cleanup);

describe("候補手の表示モード", () => {
  test("既定は表", () => {
    const { container } = mount();

    expect(container.querySelector(".candidate-table")).not.toBeNull();
  });

  test("設定の綴りで本体が決まる", () => {
    saved.mode = "rows";
    const { container } = mount();

    expect(container.querySelector(".candidates-section")).not.toBeNull();
    expect(container.querySelector(".candidate-table")).toBeNull();
  });

  /**
   * 最善手を別の箱にしない。箱にすると同じデータが2つの体系で並び、
   * 表と行のモードで並びが揃わない。どちらのモードでも1行目に入る。
   */
  test("どちらの見せ方でも最善手は一覧の1行目に入る", () => {
    saved.mode = "rows";
    const rows = mount();
    expect(rows.container.querySelectorAll(".candidates-section .move-sequence")).toHaveLength(2);
    cleanup();

    saved.mode = "table";
    const table = mount();
    expect(table.container.querySelectorAll(".candidate-table__row")).toHaveLength(2);
  });

  test("知らない綴りが設定に残っていても既定へ落ちる", () => {
    saved.mode = "kanban";
    const { container } = mount();

    expect(container.querySelector(".candidate-table")).not.toBeNull();
  });
});
