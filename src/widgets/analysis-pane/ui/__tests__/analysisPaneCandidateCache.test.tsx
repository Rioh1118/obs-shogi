// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEffect } from "react";

// **barrel を通さない。** キャッシュを作る関数と書く関数にはスライスの外からの本番の呼び出し側が
// 居ない（呼ぶのは `entities/analysis` の provider だけ）ので、載せると
// `scripts/check-deadcode.sh` の到達しない export が1つ増える。載せていない実体への
// 深い import は `src/__tests__/sliceBarrels.test.ts` が許している。
import { createCandidateCache } from "@/entities/analysis/lib/candidateCache";
import { rememberCandidates } from "@/entities/analysis/lib/rememberCandidates";
import { runtimeKeyOf, type AnalysisCandidate, type EngineRuntimeConfig } from "@/entities/engine";

/**
 * 停止中に出る候補手のキャッシュを、この画面は持たない。
 *
 * この画面はドックの `AppErrorBoundary` の内側にあり、そこからの復帰で作り直される
 * （タブ化を入れるとタブ切替でも作り直される。経路の一覧は
 * `entities/analysis/lib/candidateCache.ts`）。保存場所をこの画面に置くと、
 * 作り直された回だけキャッシュが空に戻る —— エンジンのセッションも `state.candidates` も
 * 何も失っていないのに、画面からだけ候補手が消える。
 *
 * ここが見るのは「キャッシュが画面より長生きする置き場から来ている」まで。
 * 実際に `AnalysisProvider` がそういう置き場を持つことは
 * `entities/analysis/model/__tests__/provider.test.tsx` が、キャッシュそのものの振る舞いは
 * `entities/analysis/lib/__tests__/candidateCache.test.ts` が見る。
 *
 * キャッシュは**テストの側で作って持ち回す**。画面の外に置かれていれば作り直しを跨いで
 * 残る、という関係がそのまま写るため。
 */

const INITIAL_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
/** `INITIAL_SFEN` から ▲７六歩 を指した局面。手番は後手。 */
const AFTER_7G7F_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
/** `INITIAL_SFEN` から ▲２六歩 を指した局面。手番は後手。 */
const AFTER_2G2F_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w - 2";

const RUNTIME_A: EngineRuntimeConfig = {
  enginePath: "/engines/a",
  evalPath: null,
  book: null,
  values: {},
};
const RUNTIME_B: EngineRuntimeConfig = { ...RUNTIME_A, enginePath: "/engines/b" };
/** `RUNTIME_A` のエンジンが出した候補手に記される鍵 */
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
// キャッシュを書くのは `AnalysisProvider` の effect。その代わりに、描くたびにコミットの後で書く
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
  "@/widgets/analysis-pane/lib/useEngineStatus",
  () =>
    ({
      useEngineStatus: () =>
        statusOverride.value ?? (analysis.state.isAnalyzing ? "analyzing" : "standing-by"),
    }) satisfies typeof import("@/widgets/analysis-pane/lib/useEngineStatus"),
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
// この画面は評価値バーの出し分けと表示モードのために設定を引く。キャッシュの経路には関係しない。
// **モードは「行」に固定する** —— キャッシュが出ているかを `.candidates-section` で見るため
vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({
    config: { analysis_display_mode: "rows" },
    setDisplayConfig: vi.fn(),
  }),
}));

const { default: AnalysisPane } = await import("@/widgets/analysis-pane/ui/AnalysisPane");

/** 出ている候補手の行数。**最善手も1行目として入る。** 0 なら「候補手なし」が出る。 */
const shownCandidates = (container: HTMLElement) =>
  container.querySelectorAll(".candidates-section .move-sequence").length;

/**
 * 出ている候補手の指し手そのもの。
 *
 * **件数では足りない。** キャッシュと `state.candidates` がどちらも同じ件数を持つ場面では、
 * 件数を見るだけの判定は「キャッシュを一度も読まない実装」を素通しする。
 */
const shownCandidateMoves = (container: HTMLElement) =>
  [...container.querySelectorAll(".candidates-section .move-sequence__move")]
    .map((node) => node.textContent)
    .join("");

/** 初形での候補手。2番手は ▲２六歩。 */
const candidatesAtInitial: AnalysisCandidate[] = [
  { rank: 1, first_move: "7g7f", pv_line: ["7g7f"], depth: 20 },
  { rank: 2, first_move: "2g2f", pv_line: ["2g2f"], depth: 20 },
];

/** ▲７六歩 のあとの局面での候補手。2番手は △３四歩。 */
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

/**
 * 解析を回して止める。キャッシュはここで書かれる。
 *
 * **`candidates` を空にしない。** `stop_analysis` は `isAnalyzing` とセッションだけを落とし、
 * `candidates` と `analyzedSfen` を残す（`entities/analysis/model/reducer.ts`）。
 * 空にするとアプリに無い状態を試すことになる。
 */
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
  /**
   * キャッシュを読んでいることを、`state.candidates` と別の値で固定する。
   * 停止しても `candidates` は残るので（`stop_analysis` は触らない）、戻ってきた局面の
   * キャッシュと、いま `state` に載っている候補手が別物になる場面を作る。
   * 停止中の分岐を `state.candidates` に差し替える実装はここで落ちる。
   */
  test("戻ってきた局面では、その局面のキャッシュを出す（`state` に残っている候補手ではない）", () => {
    // 初形を解析して止める
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = INITIAL_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = candidatesAtInitial;
    const view = render(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    // ▲７六歩 の局面へ進めて解析して止める。`state.candidates` はこちらになる
    game.state.cursor = { tesuuPointer: "1,[]" };
    game.view.currentSfen = AFTER_7G7F_SFEN;
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = AFTER_7G7F_SFEN;
    analysis.state.candidates = candidatesAfter7g7f;
    view.rerender(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);

    // 初形へ戻る。`state.candidates` は ▲７六歩 側のまま
    game.state.cursor = { tesuuPointer: "0,[]" };
    game.view.currentSfen = INITIAL_SFEN;
    view.rerender(<AnalysisPane />);

    expect(shownCandidateMoves(view.container)).toContain("２六歩");
    expect(shownCandidateMoves(view.container)).not.toContain("３四歩");
  });

  /**
   * 改名するとツリーが組み直され、行の ID が振り直される。盤の棋譜は同じなので、キャッシュも同じ
   */
  test("棋譜を改名しても、同じ局面のキャッシュが出る", () => {
    const view = analyzeThenStop();

    fileTree.selectedNode = { id: "file-a-renamed" };
    view.rerender(<AnalysisPane />);

    expect(shownCandidateMoves(view.container)).toContain("２六歩");
  });

  /**
   * 盤の局面の候補手は `state` にも残っているので、見るのは別の局面のキャッシュ。
   * 初形のキャッシュを持ったまま ▲７六歩 を読んで止め、フォルダを押してから初形へ戻る
   */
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

  /**
   * ツリーの選択は盤より先に動く。選択が替わってから別の棋譜が盤に載るまでの間、盤には前の棋譜の
   * 局面が残る。その間の候補手を新しい棋譜の同じ手数に書くと、載った後の別の局面に出る
   */
  test("別の棋譜が盤に載るまでの間の候補手が、載った後の局面に出ない", () => {
    analysis.state.isAnalyzing = true;
    analysis.state.analyzedSfen = INITIAL_SFEN;
    analysis.state.analyzedEngineKey = ENGINE_A;
    analysis.state.candidates = twoCandidates;
    const view = render(<AnalysisPane />);

    fileTree.selectedNode = { id: "file-b" };
    view.rerender(<AnalysisPane />);

    // 載った棋譜は ▲７六歩 の局面から始まる。手数と分岐は同じ
    game.view.currentSfen = AFTER_7G7F_SFEN;
    view.rerender(<AnalysisPane />);
    analysis.state.isAnalyzing = false;
    view.rerender(<AnalysisPane />);
    view.rerender(<AnalysisPane />);

    expect(shownCandidates(view.container)).toBe(0);
  });

  /** 分岐を入れ替えると、同じ手数と分岐の番号が別の局面を指す */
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

  /**
   * キャッシュを書くのはコミットの後なので、読み手の最初の描画はまだ書かれていない。
   * 検討のタブを開いていない間に読んで止め、開いた回がこれに当たる。
   * 書かれるのを待つ実装は、書いても描き直さないので、次に局面を動かすまで空のまま
   */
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

  /**
   * 作り直した画面が、`state` に無い局面の候補手をキャッシュから出す。上の1本は `state` の候補手が
   * 盤の局面のものなので、キャッシュを読まなくても通る
   */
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

  /** キャッシュの鍵に棋譜は入らない。開いている棋譜だけが替わっても、同じ局面なら候補手は残る */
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

  /**
   * 中断中は `state.candidates` に前のエンジンの候補手が残っている。プリセットを替えた後の
   * 描画で、それを新しいエンジンの鍵へ書かない。戻せば前のエンジンのキャッシュは出る
   */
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
