// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEffect } from "react";

import { createCandidateCache } from "@/entities/analysis/lib/candidateCache";
import { rememberCandidates } from "@/entities/analysis/lib/rememberCandidates";
import { runtimeKeyOf, type AnalysisCandidate, type EngineRuntimeConfig } from "@/entities/engine";

const INITIAL_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const AFTER_7G7F_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
const AFTER_2G2F_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 2";

const RUNTIME_A: EngineRuntimeConfig = {
  enginePath: "/engines/a",
  evalPath: null,
  book: null,
  values: {},
};
const RUNTIME_B: EngineRuntimeConfig = { ...RUNTIME_A, enginePath: "/engines/b" };
const ENGINE_A = runtimeKeyOf(RUNTIME_A);

const statusOverride = { value: null as "starting" | null };

const analysis = {
  state: {
    isAnalyzing: false,
    analyzedSfen: null as string | null,
    analyzedEngineKey: null as string | null,
    candidates: [] as AnalysisCandidate[],
  },
  candidateCache: createCandidateCache(),
};

const game = {
  state: { cursor: { tesuuPointer: "0,[]" } as { tesuuPointer: string } | null },
  view: { currentSfen: INITIAL_SFEN as string | null, currentTurn: Color.Black },
};

const fileTree = { selectedNode: { id: "file-a" } as { id: string } | null };
const presets = { runtimeConfig: RUNTIME_A as EngineRuntimeConfig | null };

vi.mock("@/entities/mate-search/model/useMateSearch", () => {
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
vi.mock("@/entities/analysis", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@/entities/analysis")>()),
    useAnalysis: () => {
      useEffect(() => {
        rememberCandidates(analysis.candidateCache, analysis.state);
      });
      return analysis;
    },
  };
});
vi.mock(
  "@/widgets/analysis-pane/model/useEngineStatus",
  () =>
    ({
      useEngineStatus: () =>
        statusOverride.value ?? (analysis.state.isAnalyzing ? "analyzing" : "standing-by"),
    }) satisfies typeof import("@/widgets/analysis-pane/model/useEngineStatus"),
);
vi.mock("@/entities/game", () => {
  const mocked = { useGame: () => game };
  return {
    ...mocked,
    useGamePosition: () => ({ ...mocked.useGame().view, changedInTrial: false }),
  };
});
vi.mock("@/entities/file-tree", () => ({ useFileTree: () => fileTree }));
vi.mock("@/entities/engine-presets/model/useEnginePresets", () => ({
  useEnginePresets: () => presets,
}));
vi.mock("@/features/settings/model/useOpenSettings", () => {
  const mocked = { useOpenSettings: () => () => {} };
  return mocked satisfies typeof import("@/features/settings/model/useOpenSettings");
});
vi.mock("@/entities/app-config/model/useAppConfig", () => ({
  useAppConfig: () => ({
    config: { analysis_display_mode: "rows" },
    setDisplayConfig: vi.fn(),
  }),
}));

const { default: AnalysisPane } = await import("@/widgets/analysis-pane/ui/AnalysisPane");

const shownCandidates = (container: HTMLElement) =>
  container.querySelectorAll(".candidates-section .move-sequence").length;

const shownCandidateMoves = (container: HTMLElement) =>
  [...container.querySelectorAll(".candidates-section .move-sequence__move")]
    .map((node) => node.textContent)
    .join("");

const candidatesAtInitial: AnalysisCandidate[] = [
  { rank: 1, first_move: "7g7f", pv_line: ["7g7f"], depth: 20 },
  { rank: 2, first_move: "2g2f", pv_line: ["2g2f"], depth: 20 },
];

const candidatesAfter7g7f: AnalysisCandidate[] = [
  { rank: 1, first_move: "8c8d", pv_line: ["8c8d"], depth: 20 },
  { rank: 2, first_move: "3c3d", pv_line: ["3c3d"], depth: 20 },
];

const twoCandidates = candidatesAtInitial;

beforeEach(() => {
  statusOverride.value = null;
  analysis.state.isAnalyzing = false;
  analysis.state.analyzedSfen = null;
  analysis.state.analyzedEngineKey = null;
  analysis.state.candidates = [];
  game.state.cursor = { tesuuPointer: "0,[]" };
  game.view.currentSfen = INITIAL_SFEN;
  fileTree.selectedNode = { id: "file-a" };
  presets.runtimeConfig = RUNTIME_A;
  analysis.candidateCache = createCandidateCache();
});

afterEach(() => cleanup());

function analyzeThenStop() {
  analysis.state.isAnalyzing = true;
  analysis.state.analyzedSfen = INITIAL_SFEN;
  analysis.state.analyzedEngineKey = ENGINE_A;
  analysis.state.candidates = twoCandidates;
  const view = render(<AnalysisPane />);

  analysis.state.isAnalyzing = false;
  view.rerender(<AnalysisPane />);

  return view;
}

describe("解析ペインの候補手のキャッシュ", () => {
  test("戻ってきた局面では、その局面のキャッシュを出す（`state` に残っている候補手ではない）", () => {
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = INITIAL_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = candidatesAtInitial;
    const view = render(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    game.state.cursor = { tesuuPointer: "1,[]" };
    game.view.currentSfen = AFTER_7G7F_SFEN;
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = AFTER_7G7F_SFEN;
    analysis.state.candidates = candidatesAfter7g7f;
    view.rerender(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    game.state.cursor = { tesuuPointer: "0,[]" };
    game.view.currentSfen = INITIAL_SFEN;
    view.rerender(<AnalysisPane />);

    expect(shownCandidateMoves(view.container)).toContain("２六歩");
    expect(shownCandidateMoves(view.container)).not.toContain("３四歩");
  });

  test("棋譜を改名しても、同じ局面のキャッシュが出る", () => {
    const view = analyzeThenStop();

    fileTree.selectedNode = { id: "file-a-renamed" };
    view.rerender(<AnalysisPane />);

    expect(shownCandidateMoves(view.container)).toContain("２六歩");
  });

  test("ツリーでフォルダを押しても、キャッシュが消えない", () => {
    const view = analyzeThenStop();
    game.state.cursor = { tesuuPointer: "1,[]" };
    game.view.currentSfen = AFTER_7G7F_SFEN;
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = AFTER_7G7F_SFEN;
    analysis.state.candidates = candidatesAfter7g7f;
    view.rerender(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    fileTree.selectedNode = { id: "folder" };
    view.rerender(<AnalysisPane />);
    game.state.cursor = { tesuuPointer: "0,[]" };
    game.view.currentSfen = INITIAL_SFEN;
    view.rerender(<AnalysisPane />);

    expect(shownCandidateMoves(view.container)).toContain("２六歩");
  });

  test("別の棋譜が盤に載るまでの間の候補手が、載った後の局面に出ない", () => {
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = INITIAL_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = twoCandidates;
    const view = render(<AnalysisPane />);

    fileTree.selectedNode = { id: "file-b" };
    view.rerender(<AnalysisPane />);

    game.view.currentSfen = AFTER_7G7F_SFEN;
    view.rerender(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);
    view.rerender(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(0);
  });

  test("分岐を入れ替えたあと、同じ手数に前の線の候補手が出ない", () => {
    game.state.cursor = { tesuuPointer: "1,[]" };
    game.view.currentSfen = AFTER_7G7F_SFEN;
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = AFTER_7G7F_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = candidatesAfter7g7f;
    const view = render(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    game.view.currentSfen = AFTER_2G2F_SFEN;
    view.rerender(<AnalysisPane />);
    view.rerender(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(0);
  });

  test("起動を待っている間に検討の意思を立てても、キャッシュの読み筋が読める", () => {
    analyzeThenStop();
    cleanup();
    statusOverride.value = "starting";
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = null;

    const { container } = render(<AnalysisPane />);

    expect(container.textContent).toContain("７六歩");
  });

  test("解析を止めても、直前に届いていた候補手が残る", () => {
    const view = analyzeThenStop();

    expect(shownCandidates(view.container)).toBe(2);
  });

  test("まだキャッシュに書かれていない候補手も、最初の描画で出る", () => {
    analysis.state.analyzedSfen = INITIAL_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = twoCandidates;

    const view = render(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(2);
  });

  test("停止中にunmount されて作り直されても、直前に見えていた候補手が出る", () => {
    analyzeThenStop().unmount();

    const again = render(<AnalysisPane />);

    expect(shownCandidates(again.container)).toBe(2);
  });

  test("作り直した画面でも、`state` に残っていない局面の候補手をキャッシュから出す", () => {
    const view = analyzeThenStop();
    game.view.currentSfen = AFTER_7G7F_SFEN;
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = AFTER_7G7F_SFEN;
    analysis.state.candidates = candidatesAfter7g7f;
    view.rerender(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);
    view.unmount();

    game.view.currentSfen = INITIAL_SFEN;
    const again = render(<AnalysisPane />);

    expect(shownCandidateMoves(again.container)).toContain("２六歩");
  });

  test("盤と違う局面の候補手は盤の局面には出ず、その局面へ動かすと出る", () => {
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = AFTER_7G7F_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = candidatesAfter7g7f;
    const view = render(<AnalysisPane />);

    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);
    expect(shownCandidates(view.container)).toBe(0);

    game.view.currentSfen = AFTER_7G7F_SFEN;
    view.rerender(<AnalysisPane />);
    expect(shownCandidates(view.container)).toBe(candidatesAfter7g7f.length);
  });

  test("解析中に棋譜が替わっても、同じ局面なら候補手が残る", () => {
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = INITIAL_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = twoCandidates;
    const view = render(<AnalysisPane />);

    fileTree.selectedNode = { id: "file-b" };
    view.rerender(<AnalysisPane />);

    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(2);
  });

  test("プリセットを替えると、前のエンジンのキャッシュは出ない", () => {
    const view = analyzeThenStop();

    presets.runtimeConfig = RUNTIME_B;
    view.rerender(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(0);
  });

  test("中断中にプリセットを替えても、新しいプリセットの鍵は空のまま", () => {
    const view = analyzeThenStop();

    presets.runtimeConfig = RUNTIME_B;
    view.rerender(<AnalysisPane />);
    view.rerender(<AnalysisPane />);
    expect(shownCandidates(view.container)).toBe(0);

    presets.runtimeConfig = RUNTIME_A;
    view.rerender(<AnalysisPane />);
    expect(shownCandidates(view.container)).toBe(2);
  });

  test("同じ局面で読み直して、候補手が届く前に止めても、前のキャッシュが残る", () => {
    const view = analyzeThenStop();

    analysis.state.isAnalyzing = true;
    analysis.state.candidates = [];
    view.rerender(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(2);
  });

  test("局面を動かすと、その局面のキャッシュだけを出す", () => {
    const view = analyzeThenStop();

    game.state.cursor = { tesuuPointer: "1,[]" };
    game.view.currentSfen = AFTER_7G7F_SFEN;
    view.rerender(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(0);
  });
});
