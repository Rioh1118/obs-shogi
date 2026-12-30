import { describe, it, expect } from "vitest";

import { initialState, reducer } from "@/entities/search/model/reducer";
import type { SearchState } from "@/entities/search/model/types";

type Warn = SearchState["warns"][number];

function warn(kind: Warn["kind"], n: number): Warn {
  return { kind, path: `/w/${kind}${n}`, message: `${kind} ${n}` };
}

function push(state: SearchState, payload: Warn): SearchState {
  return reducer(state, { type: "index_warn", payload });
}

describe("警告の積み方", () => {
  it("続けて届いた同じ警告は積まない", () => {
    const p = warn("place", 1);
    let s = push(initialState, p);
    s = push(s, { ...p });
    s = push(s, { ...p });
    expect(s.warns).toHaveLength(1);
  });

  it("間に別の警告が挟まっても、同じ警告は積み増さない", () => {
    const p = warn("place", 1);
    let s = push(initialState, p);
    s = push(s, warn("file", 1));
    s = push(s, { ...p });
    expect(s.warns.filter((w) => w.kind === "place")).toHaveLength(1);
    expect(s.warns).toHaveLength(2);
  });

  it("3本の組を繰り返し受け取っても3本のまま", () => {
    const round = [
      { kind: "place" as const, path: "/w/新規", message: "検索に出ません" },
      { kind: "place" as const, path: "/w/既存", message: "前回のまま残ります" },
      { kind: "place" as const, path: "", message: "場所が分かりません" },
    ];
    let s = initialState;
    for (let r = 0; r < 4; r++) for (const p of round) s = push(s, { ...p });
    expect(s.warns).toHaveLength(3);
  });

  it("また出た警告は新しい側へ動く", () => {
    const p = warn("place", 1);
    let s = push(initialState, p);
    s = push(s, warn("file", 1));
    s = push(s, { ...p });
    expect(s.warns[s.warns.length - 1].kind).toBe("place");
  });

  it("上限を超えても、場所の警告は残る", () => {
    let s = push(initialState, warn("place", 1));
    for (let i = 0; i < 250; i++) s = push(s, warn("file", i));

    expect(s.warns.filter((w) => w.kind === "place")).toHaveLength(1);
    expect(s.warns.length).toBeLessThanOrEqual(200);
  });

  it("上限を超えたら、場所の警告は新しい20件だけを残す", () => {
    let s = initialState;
    for (let i = 0; i < 30; i++) s = push(s, warn("place", i));
    for (let i = 0; i < 250; i++) s = push(s, warn("file", i));

    const places = s.warns.filter((w) => w.kind === "place");
    expect(places).toEqual(Array.from({ length: 20 }, (_, i) => warn("place", i + 10)));
    expect(s.warns).toHaveLength(200);
    expect(s.warns[199]).toEqual(warn("file", 249));
  });
});
