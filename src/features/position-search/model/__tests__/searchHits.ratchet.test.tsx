// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import { cursorFromLite, type CursorLite } from "@/entities/search";

/**
 * 局面検索の当たりを、検索の画面と同じ入口（`applyCursor(cursorFromLite(…))`）で開くと、
 * 引いた局面に着く。
 *
 * 当たりは Rust の `every_position_hits_the_same_places` が索引を組んで引いた結果と同じ。
 * 2つを1つの fixture に繋ぐので、索引の読み手と画面の読み手のどちらを替えても同じテストで比べられる。
 */
const FIXTURE = resolve(__dirname, "../../../../../src-tauri/tests/fixtures/search_hits.json");

type Hit = CursorLite & { file: string };
type Unreached = { issue: string; sfen: string; hit: Hit; opensAt: string };

const { files, queries, unreached } = JSON.parse(readFileSync(FIXTURE, "utf8")) as {
  files: Record<string, { format: KifuFormat; source: string[] }>;
  queries: { sfen: string; hits: Hit[] }[];
  unreached: Unreached[];
};

const text = (lines: string[]) => `${lines.join("\n")}\n`;
/** 局面の同一性は手数を見ない。索引の鍵も手数を持たない */
const positionOf = (sfen: string | null) => (sfen ?? "").split(" ").slice(0, 3).join(" ");
const sameHit = (a: Hit, b: Hit) =>
  a.file === b.file &&
  a.tesuu === b.tesuu &&
  JSON.stringify(a.forkPointers) === JSON.stringify(b.forkPointers);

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

function openedAt(game: { current: GameContextType | null }, hit: CursorLite): string | null {
  act(() => game.current!.applyCursor(cursorFromLite(hit)));
  expect(game.current!.state.error, `開けない: ${JSON.stringify(hit)}`).toBeNull();
  return game.current!.view.currentSfen;
}

type Node = { move?: unknown; forks?: Node[][] };

/** 画面の読み手が着ける全部の位置。本譜と、全部の変化の全部の手 */
function everyCursor(jkf: JKFData): CursorLite[] {
  const out: CursorLite[] = [];
  const walk = (line: Node[], first: number, forkPointers: CursorLite["forkPointers"]) => {
    line.forEach((node, i) => {
      const te = first + i;
      node.forks?.forEach((fork, forkIndex) =>
        walk(fork, te, [...forkPointers, { te, forkIndex }]),
      );
      if (te === 0 || node.move) out.push({ tesuu: te, forkPointers });
    });
  };
  walk(jkf.moves as Node[], 0, []);
  return out;
}

describe.each(Object.entries(files))("%s", (name, { format, source }) => {
  const jkf = parseKifuContentToJKF(text(source), format);
  const hits = queries.flatMap(({ sfen, hits }) =>
    hits.filter((hit) => hit.file === name).map((hit) => ({ sfen, hit })),
  );

  test("当たりを開くと、引いた局面に着く", async () => {
    const game = await mountLoaded(jkf);
    expect(hits.length, "この棋譜に当たりが1つも無い").toBeGreaterThan(0);
    for (const { sfen, hit } of hits) {
      const known = unreached.find((u) => u.sfen === sfen && sameHit(u.hit, hit));
      const opened = openedAt(game, hit);
      if (known) {
        expect(positionOf(opened), `${known.issue}: ${JSON.stringify(hit)}`).toBe(
          positionOf(known.opensAt),
        );
        expect(positionOf(opened)).not.toBe(positionOf(sfen));
      } else {
        expect(positionOf(opened), JSON.stringify(hit)).toBe(positionOf(sfen));
      }
    }
  });

  test("画面で着ける局面を、全部引いてある", async () => {
    const game = await mountLoaded(jkf);
    const queried = new Set(queries.map(({ sfen }) => positionOf(sfen)));
    for (const cursor of everyCursor(jkf)) {
      expect(queried, JSON.stringify(cursor)).toContain(positionOf(openedAt(game, cursor)));
    }
  });
});

test("着かない当たりは全部 fixture の当たりにあり、Issue を指す", () => {
  for (const u of unreached) {
    const query = queries.find(({ sfen }) => sfen === u.sfen);
    expect(query?.hits.some((hit) => sameHit(hit, u.hit))).toBe(true);
    expect(u.issue).toMatch(/^#\d+$/);
  }
});
