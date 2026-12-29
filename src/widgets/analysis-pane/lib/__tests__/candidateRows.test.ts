import { describe, expect, test } from "vitest";
import type { AnalysisCandidate } from "@/entities/engine";
import { MULTIPV_MAX } from "@/entities/engine-presets";
import { candidateRowsOf } from "@/widgets/analysis-pane/lib/candidateRows";
import { MAX_VISIBLE_CANDIDATES } from "@/widgets/analysis-pane/lib/visibleCandidates";

const BLACK = {
  sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
  isBlackTurn: true,
};
const WHITE = {
  sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2",
  isBlackTurn: false,
};

const cp = (value: number) => ({ value, kind: "Centipawn" as const });

const candidate = (rank: number, over: Partial<AnalysisCandidate> = {}): AnalysisCandidate => ({
  rank,
  first_move: "7g7f",
  pv_line: ["7g7f"],
  evaluation: cp(0),
  ...over,
});

describe("候補手の行", () => {
  test("上限はプリセットが増やせる数と同じ", () => {
    expect(MAX_VISIBLE_CANDIDATES).toBe(MULTIPV_MAX);
  });

  test("上限を超えた分は落とす", () => {
    const many = Array.from({ length: MULTIPV_MAX + 3 }, (_, i) => candidate(i + 1));

    expect(candidateRowsOf(many, BLACK)).toHaveLength(MULTIPV_MAX);
  });

  test("最善手は `rank` がいちばん小さい行", () => {
    const rows = candidateRowsOf([candidate(2), candidate(1)], BLACK);

    expect(rows.map((r) => r.isBest)).toEqual([false, true]);
  });

  test("順位が1から始まらなくても、いちばん小さい順位を最善手とする", () => {
    const rows = candidateRowsOf([candidate(3), candidate(2)], BLACK);

    expect(rows.map((r) => r.isBest)).toEqual([false, true]);
  });

  test("候補が無ければ行も無い", () => {
    expect(candidateRowsOf([], BLACK)).toEqual([]);
  });

  test("読み筋は局面から指す順に表記する", () => {
    const [row] = candidateRowsOf([candidate(1, { pv_line: ["7g7f", "3c3d"] })], BLACK);

    expect(row.moves.map((m) => m.move)).toEqual(["☗７六歩", "☖３四歩"]);
  });

  test("読み筋が無ければ、1手目だけを出す", () => {
    const [row] = candidateRowsOf([candidate(1, { pv_line: [] })], BLACK);

    expect(row.moves.map((m) => m.move)).toEqual(["☗７六歩"]);
  });

  test("読み筋も1手目も無ければ、読み筋は空", () => {
    const [row] = candidateRowsOf([candidate(1, { pv_line: [], first_move: null })], BLACK);

    expect(row.moves).toEqual([]);
  });

  test("局面が無ければ、行は残して読み筋を空にする", () => {
    const [row] = candidateRowsOf([candidate(1)], { sfen: null, isBlackTurn: true });

    expect(row).toMatchObject({ rank: 1, moves: [] });
  });

  test("評価値は、後手番なら符号を返して先手から見た値にする", () => {
    const raw = [candidate(1, { evaluation: cp(80) }), candidate(2, { evaluation: null })];

    expect(candidateRowsOf(raw, BLACK).map((r) => r.evaluation)).toEqual([cp(80), null]);
    expect(candidateRowsOf(raw, WHITE).map((r) => r.evaluation)).toEqual([cp(-80), null]);
  });

  test("定跡の指し手は、印が付いた行だけ", () => {
    const rows = candidateRowsOf([candidate(1, { from_book: true }), candidate(2)], BLACK);

    expect(rows.map((r) => r.fromBook)).toEqual([true, false]);
  });
});
