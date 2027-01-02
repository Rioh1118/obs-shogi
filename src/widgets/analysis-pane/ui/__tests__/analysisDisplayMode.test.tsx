// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createCandidateCache } from "@/entities/analysis/lib/candidateCache";
import type { AnalysisCandidate } from "@/entities/engine";
import type { EnginePreset } from "@/entities/engine-presets";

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

const saved = {
  mode: null as string | null,
  bar: null as boolean | null,
  layout: null as string | null,
};
const engine = { preset: null as Partial<EnginePreset> | null };
const mate = { ownsTable: false };
const setDisplayConfig = vi.fn(async (patch: { analysis_display_mode?: string | null }) => {
  if (patch.analysis_display_mode !== undefined) saved.mode = patch.analysis_display_mode ?? null;
  return { success: true as const, data: undefined };
});

vi.mock("@/entities/mate-search/model/useMateSearch", () => {
  const mocked = {
    useMateSearch: () => ({
      state: mate.ownsTable
        ? {
            phase: "searching" as const,
            stopping: false,
            sessionId: null,
            startedAt: 0,
            sfen: INITIAL_SFEN,
            candidates: analysis.state.candidates,
          }
        : { phase: "closed" as const },
      ownsTable: mate.ownsTable,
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
  "@/widgets/analysis-pane/model/useEngineStatus",
  () =>
    ({
      useEngineStatus: () => (analysis.state.isAnalyzing ? "analyzing" : "standing-by"),
    }) satisfies typeof import("@/widgets/analysis-pane/model/useEngineStatus"),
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
  useEnginePresets: () => ({
    state: { selectedPresetId: "p" },
    selectedPreset: engine.preset,
  }),
}));
vi.mock("@/entities/study-positions/model/useStudyPositions", () => ({
  useStudyPositions: () => ({ findBySfen: () => null }),
}));
vi.mock("@/features/board-orientation", () => ({
  useBoardOrientation: () => ({ isGotePov: false, toggle: vi.fn() }),
}));
vi.mock("@/features/settings/model/useOpenSettings", () => ({ useOpenSettings: () => vi.fn() }));
vi.mock("@/entities/app-config/model/useAppConfig", () => ({
  useAppConfig: () => ({
    config: {
      analysis_display_mode: saved.mode,
      show_evaluation_bar: saved.bar,
      workspace_layout: saved.layout,
    },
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
  saved.bar = null;
  saved.layout = null;
  engine.preset = null;
  mate.ownsTable = false;
  setDisplayConfig.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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

test.each([
  [null, false],
  [false, false],
  [true, true],
])("評価値バーは、設定が %s なら %s", (bar, shown) => {
  saved.bar = bar;
  const { container } = mount();

  expect(container.querySelector(".evaluation-bar") !== null).toBe(shown);
});

describe("読み筋の行数", () => {
  const WRAPPED = "analysis-pane__body--pv-wrapped";
  const stubHeight = (height: number) =>
    vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 500, height));

  test.each([
    ["wide-board", 300, true],
    ["wide-board", 190, false],
    ["standard", 300, false],
  ])("%s の配置で表の高さが %ipx の場合に、折り返すかどうかは %s", (layout, height, wraps) => {
    saved.layout = layout;
    stubHeight(height);
    const { container } = mount();

    const body = container.querySelector<HTMLElement>(".analysis-pane__body")!;
    expect(body.classList.contains(WRAPPED)).toBe(wraps);
  });

  const linesShown = (height: number) => {
    saved.layout = "wide-board";
    stubHeight(height);
    const body = mount().container.querySelector<HTMLElement>(".analysis-pane__body")!;
    return Number(body.style.getPropertyValue("--pv-lines"));
  };

  test.each([
    ["3", 9],
    ["5", 5],
    ["8", 3],
  ])("候補手の数の設定が%s本の場合に、届いた候補手が2本でも%i行にする", (MultiPV, lines) => {
    engine.preset = { label: "研究用", options: { MultiPV } };

    expect(linesShown(600)).toBe(lines);
  });

  test("詰み探索の結果を表示している間は、設定ではなく、届いた候補手の数で計算する", () => {
    engine.preset = { label: "研究用", options: { MultiPV: "8" } };
    mate.ownsTable = true;

    expect(linesShown(600)).toBe(14);
  });

  test("候補手がない間は、折り返す表示にしない", () => {
    saved.layout = "wide-board";
    stubHeight(300);
    const candidates = analysis.state.candidates;
    analysis.state.candidates = [];
    const { container } = mount();
    analysis.state.candidates = candidates;

    expect(container.querySelector(`.${WRAPPED}`)).toBeNull();
  });
});
