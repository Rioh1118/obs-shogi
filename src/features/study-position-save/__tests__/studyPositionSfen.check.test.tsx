// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import { stateFromSfen } from "@/entities/position/lib/positionDraft";
import { sfenToPositionKey } from "@/entities/study-positions/lib/sfenToPositionKey";

/**
 * 研究局面に保存する SFEN の形と、それを読み直す入口。
 *
 * 研究局面の保存は、盤の `view.currentSfen` をそのまま `study_positions.json` に書く。
 * 書き手を替えても、保存済みの SFEN が読め、同じ局面が同じ鍵になることを、ここに並べた SFEN で見る。
 */

/** 角を交換し、後手が角を打つまでの12手。両方の持駒と2桁の手数を作る */
const KIF = [
  "手合割：平手",
  "手数----指手---------消費時間--",
  "   1 ７六歩(77)",
  "   2 ３四歩(33)",
  "   3 ２二角成(88)",
  "   4 同　銀(31)",
  "   5 ６八銀(79)",
  "   6 ６二銀(71)",
  "   7 ４八銀(39)",
  "   8 １四歩(13)",
  "   9 １六歩(17)",
  "  10 ９四歩(93)",
  "  11 ９六歩(97)",
  "  12 ４五角打",
  "",
].join("\n");

/**
 * 今の書き手が書く SFEN。手数の欄は指した手の数で、0手目だけ 1 になる。
 * 持駒は先手から、飛・角・金・銀・桂・香・歩の順
 */
const FROM_KIF: { ply: number; sfen: string }[] = [
  { ply: 0, sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1" },
  { ply: 1, sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 1" },
  { ply: 3, sfen: "lnsgkgsnl/1r5+B1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL w B 3" },
  { ply: 4, sfen: "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL b Bb 4" },
  {
    ply: 11,
    sfen: "ln1gkg1nl/1r1s3s1/1ppppp1p1/p5p1p/9/P1P5P/1P1PPPPP1/3S1S1R1/LN1GKG1NL w Bb 11",
  },
  {
    ply: 12,
    sfen: "ln1gkg1nl/1r1s3s1/1ppppp1p1/p5p1p/5b3/P1P5P/1P1PPPPP1/3S1S1R1/LN1GKG1NL b B 12",
  },
];

/** 開始局面を SFEN で与えた棋譜。与えた SFEN の持駒の並びと手数は、書き手が書き直す */
const FROM_START: { given: string; sfen: string }[] = [
  {
    given: "l4k1nl/4s1g2/2n1p2p1/p1p3P1p/1p3S1P1/P1P2S2P/1P+b1PP3/2R6/LNK4NL b 2PGR2p2gsb 7",
    sfen: "l4k1nl/4s1g2/2n1p2p1/p1p3P1p/1p3S1P1/P1P2S2P/1P+b1PP3/2R6/LNK4NL b RG2Pb2gs2p 1",
  },
  {
    given: "4k4/9/9/9/9/9/9/9/4K4 w 18P4L4N4S4G2B2R 1",
    sfen: "4k4/9/9/9/9/9/9/9/4K4 w 2R2B4G4S4N4L18P 1",
  },
];

afterEach(cleanup);

/** 棋譜を盤に載せ、`useGame` の値を返す */
async function mountLoaded(jkf: JKFData) {
  const seen: { current: GameContextType | null } = { current: null };
  function Probe() {
    seen.current = useGame();
    return null;
  }
  render(
    <GameProvider>
      <Probe />
    </GameProvider>,
  );
  await act(async () => {
    const loaded = await seen.current!.loadGame(jkf, "/w/a.kif");
    expect(loaded.success).toBe(true);
  });
  return seen;
}

function startingFrom(sfen: string): JKFData {
  const data = stateFromSfen(sfen);
  expect(data, `読めない: ${sfen}`).not.toBeNull();
  return { header: {}, initial: { preset: "OTHER", data }, moves: [{}] } as unknown as JKFData;
}

describe("今の書き手が書く SFEN", () => {
  test("棋譜を進めた局面は、ここに並べた SFEN で書く", async () => {
    const game = await mountLoaded(parseKifuContentToJKF(KIF, "kif"));
    for (const { ply, sfen } of FROM_KIF) {
      act(() => game.current!.goToIndex(ply));
      expect(game.current!.view.currentSfen, `${ply} 手目`).toBe(sfen);
    }
  });

  test.each(FROM_START)("開始局面 $given は、$sfen と書く", async ({ given, sfen }) => {
    const game = await mountLoaded(startingFrom(given));
    expect(game.current!.view.currentSfen).toBe(sfen);
  });
});

describe.each([...FROM_KIF, ...FROM_START].map(({ sfen }) => sfen))("保存した %s", (sfen) => {
  test("局面の編集とプレビューの読み手が読める", () => {
    expect(stateFromSfen(sfen)).not.toBeNull();
    expect(buildPreviewDataFromSfen(sfen)).not.toBeNull();
  });

  test("読み直した局面を書き直しても、同じ鍵になる", async () => {
    const game = await mountLoaded(startingFrom(sfen));
    expect(sfenToPositionKey(game.current!.view.currentSfen ?? "")).toBe(sfenToPositionKey(sfen));
  });
});

describe("研究局面の鍵", () => {
  test.each([
    {
      sfen: FROM_KIF[3].sfen,
      key: "lnsgkg1nl/1r5s1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/7R1/LNSGKGSNL b Bb",
    },
    {
      sfen: FROM_START[0].sfen,
      key: "l4k1nl/4s1g2/2n1p2p1/p1p3P1p/1p3S1P1/P1P2S2P/1P+b1PP3/2R6/LNK4NL b RG2Pb2gs2p",
    },
  ])("$sfen の鍵は $key", ({ sfen, key }) => {
    expect(sfenToPositionKey(sfen)).toBe(key);
  });

  test("持駒の並びだけが違う SFEN は、別の鍵になる", () => {
    const { given, sfen } = FROM_START[0];
    expect(sfenToPositionKey(given)).not.toBe(sfenToPositionKey(sfen));
  });
});
