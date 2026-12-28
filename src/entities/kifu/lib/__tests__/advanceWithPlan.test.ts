import { describe, expect, test } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import {
  advanceCurrentLine,
  advanceToLeafWithPlan,
  advanceWithPlan,
  planByTe,
  PLAN_WALK_LIMIT,
} from "@/entities/kifu/lib/advanceWithPlan";
import { asBranchPlan } from "@/entities/kifu/model/cursor";
import { withRealMoves } from "@/entities/kifu/lib/__tests__/fixtures";

const mv = (tag: string, forks?: JKFMove[][]): JKFMove =>
  forks ? { comments: [tag], forks } : { comments: [tag] };

function kifu(): JKFData {
  return {
    header: {},
    moves: withRealMoves([mv("root"), mv("t1"), mv("t2", [[mv("f2")]]), mv("t3")]),
  };
}

const playerAt = (tesuu: number) => {
  const p = new KifuPlayer(kifu());
  p.goto(tesuu);
  return p;
};

describe("advanceWithPlan", () => {
  test("計画が無ければ線をそのまま1手進む", () => {
    const player = playerAt(1);
    expect(advanceWithPlan(player, planByTe(asBranchPlan([])))).toEqual({
      moved: true,
      forkIndex: null,
    });
    expect(player.tesuu).toBe(2);
  });

  test("計画どおり変化に降りると、降りた forkIndex を返す", () => {
    const player = playerAt(1);
    expect(advanceWithPlan(player, planByTe(asBranchPlan([{ te: 2, forkIndex: 0 }])))).toEqual({
      moved: true,
      forkIndex: 0,
    });
    expect(player.tesuu).toBe(2);
    expect(advanceWithPlan(player, planByTe(asBranchPlan([])))).toEqual({
      moved: false,
      forkIndex: null,
    });
  });

  test("計画が実在しない変化を指せば捨てて線を進み、forkIndex は null", () => {
    for (const forkIndex of [5, -1, 0.5, NaN]) {
      const player = playerAt(1);
      expect(advanceWithPlan(player, planByTe(asBranchPlan([{ te: 2, forkIndex }])))).toEqual({
        moved: true,
        forkIndex: null,
      });
      expect(player.tesuu).toBe(2);
      expect(player.currentStream[2]?.comments).toEqual(["t2"]);
    }
  });

  test("変化の中で計画を捨てたときは、本譜ではなく変化の続きを進む", () => {
    const branching: JKFData = {
      header: {},
      moves: withRealMoves([mv("root"), mv("t1"), mv("t2", [[mv("f2"), mv("f3")]]), mv("t3")]),
    };
    const player = new KifuPlayer(branching);
    player.goto(2, [{ te: 2, forkIndex: 0 }]);
    expect(player.currentStream[2]?.comments).toEqual(["f2"]);

    expect(advanceWithPlan(player, planByTe(asBranchPlan([{ te: 3, forkIndex: 99 }])))).toEqual({
      moved: true,
      forkIndex: null,
    });
    expect(player.currentStream[3]?.comments).toEqual(["f3"]);
  });

  test("線の末尾より先に計画が残っていても throw せず、1手も動かない", () => {
    const player = playerAt(3);
    expect(() =>
      advanceWithPlan(player, planByTe(asBranchPlan([{ te: 4, forkIndex: 0 }]))),
    ).not.toThrow();
    expect(player.tesuu).toBe(3);
    expect(advanceWithPlan(playerAt(3), planByTe(asBranchPlan([{ te: 4, forkIndex: 0 }])))).toEqual(
      {
        moved: false,
        forkIndex: null,
      },
    );
  });

  test("葉では進まない", () => {
    const player = playerAt(3);
    expect(advanceWithPlan(player, planByTe(asBranchPlan([])))).toEqual({
      moved: false,
      forkIndex: null,
    });
    expect(player.tesuu).toBe(3);
  });
});

describe("advanceCurrentLine", () => {
  test("変化の中では変化の続きを進む", () => {
    const player = playerAt(1);
    advanceWithPlan(player, planByTe(asBranchPlan([{ te: 2, forkIndex: 0 }])));
    expect(player.currentStream[2]?.comments).toEqual(["f2"]);

    expect(advanceCurrentLine(player)).toEqual({ moved: false, forkIndex: null });
  });

  test("本譜では本譜を進む", () => {
    const player = playerAt(1);
    expect(advanceCurrentLine(player)).toEqual({ moved: true, forkIndex: null });
    expect(player.currentStream[2]?.comments).toEqual(["t2"]);
  });
});

describe("planByTe", () => {
  test("同じ te が重なれば後勝ち", () => {
    const byTe = planByTe(
      asBranchPlan([
        { te: 2, forkIndex: 0 },
        { te: 2, forkIndex: 1 },
      ]),
    );
    expect(byTe.get(2)).toBe(1);
  });

  test("undefined は空の表", () => {
    expect(planByTe(undefined).size).toBe(0);
  });
});

describe("advanceToLeafWithPlan", () => {
  test("計画が無ければ本譜の末尾まで", () => {
    const player = playerAt(0);
    advanceToLeafWithPlan(player, planByTe(asBranchPlan([])));
    expect(player.tesuu).toBe(3);
  });

  test("計画どおり降りた変化の末尾まで", () => {
    const player = playerAt(0);
    advanceToLeafWithPlan(player, planByTe(asBranchPlan([{ te: 2, forkIndex: 0 }])));
    expect(player.tesuu).toBe(2);
  });

  const lineOf = (length: number) => {
    const moves: JKFMove[] = [mv("root")];
    for (let i = 0; i < length; i += 1) moves.push(mv(`t${i}`));
    return new KifuPlayer({ header: {}, moves: withRealMoves(moves) });
  };

  test("上限ちょうどの線は葉まで進める", () => {
    const player = lineOf(PLAN_WALK_LIMIT);
    expect(() => advanceToLeafWithPlan(player, planByTe(asBranchPlan([])))).not.toThrow();
    expect(player.tesuu).toBe(PLAN_WALK_LIMIT);
  });

  test("上限を超える線では throw する", () => {
    expect(() =>
      advanceToLeafWithPlan(lineOf(PLAN_WALK_LIMIT + 1), planByTe(asBranchPlan([]))),
    ).toThrow(/overflows/);
  });

  test("goto はぴったり PLAN_WALK_LIMIT 手のときだけ投げ、それより長いと投げない", () => {
    const gotoResult = (length: number) => {
      const player = lineOf(length);
      try {
        player.goto(length);
        return player.tesuu;
      } catch {
        return "threw";
      }
    };

    expect(gotoResult(PLAN_WALK_LIMIT - 1)).toBe(PLAN_WALK_LIMIT - 1);
    expect(gotoResult(PLAN_WALK_LIMIT)).toBe("threw");
    expect(gotoResult(PLAN_WALK_LIMIT + 1)).toBe(PLAN_WALK_LIMIT + 1);
  });
});
