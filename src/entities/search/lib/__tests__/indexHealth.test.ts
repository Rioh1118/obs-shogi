import { describe, it, expect } from "vitest";

import { indexHealth } from "@/entities/search/lib/indexHealth";

type Index = Parameters<typeof indexHealth>[0];

function idx(over: Partial<Index>): Index {
  return {
    state: "Ready",
    dirtyCount: 0,
    scanFailed: false,
    partiallyUnreadable: false,
    indexedFiles: 0,
    totalFiles: 0,
    doneFiles: 0,
    currentPath: null,
    ...over,
  };
}

describe("indexHealth", () => {
  it("走査の失敗が、一部を読めないより優先される", () => {
    expect(indexHealth(idx({ scanFailed: true, partiallyUnreadable: true }))).toBe("notRefreshed");
    expect(indexHealth(idx({ partiallyUnreadable: true }))).toBe("partiallyUnreadable");
  });

  it("作れなかった索引を「更新できていない」と言わない", () => {
    expect(indexHealth(idx({ state: "Empty", scanFailed: true }))).toBe("buildFailed");
    expect(indexHealth(idx({ state: "Ready", scanFailed: true }))).toBe("notRefreshed");
  });

  it("走査の失敗が、入れられなかった棋譜を飲み込まない", () => {
    expect(
      indexHealth(idx({ state: "Ready", scanFailed: true, indexedFiles: 800, totalFiles: 1000 })),
    ).toBe("notRefreshedAndPartiallyIndexed");
    expect(
      indexHealth(idx({ state: "Ready", scanFailed: true, indexedFiles: 1000, totalFiles: 1000 })),
    ).toBe("notRefreshed");
  });

  it("索引が空なら、読めない場所より先にそう言う", () => {
    expect(indexHealth(idx({ state: "Empty", partiallyUnreadable: true }))).toBe("notStarted");
  });

  it("索引に入れられなかった棋譜がある回を「準備完了」と言わない", () => {
    expect(indexHealth(idx({ indexedFiles: 800, totalFiles: 1000 }))).toBe("partiallyIndexed");
    expect(indexHealth(idx({ indexedFiles: 1000, totalFiles: 1000 }))).toBe("ok");
  });

  it("読めない場所と入れられなかった棋譜を、片方に寄せない", () => {
    expect(
      indexHealth(idx({ partiallyUnreadable: true, indexedFiles: 800, totalFiles: 1000 })),
    ).toBe("partiallyUnreadableAndIndexed");
    expect(
      indexHealth(idx({ partiallyUnreadable: true, indexedFiles: 1000, totalFiles: 1000 })),
    ).toBe("partiallyUnreadable");
    expect(indexHealth(idx({ indexedFiles: 800, totalFiles: 1000 }))).toBe("partiallyIndexed");
  });

  it("構築中の数の差を「入れられなかった」と言わない", () => {
    expect(indexHealth(idx({ state: "Building", indexedFiles: 10, totalFiles: 1000 }))).toBe(
      "building",
    );
  });

  it("まだ作っていない索引を「更新中」と言わない", () => {
    expect(indexHealth(idx({ state: "Empty" }))).toBe("notStarted");
    expect(indexHealth(idx({ state: "Building" }))).toBe("building");
    expect(indexHealth(idx({ state: "Restoring" }))).toBe("building");
    expect(indexHealth(idx({}))).toBe("ok");
  });

  it("進行中は、読めない場所より先に見る", () => {
    for (const state of ["Restoring", "Building", "Updating"] as const) {
      expect(indexHealth(idx({ state, partiallyUnreadable: true }))).toBe("building");
      expect(indexHealth(idx({ state, scanFailed: true }))).toBe("building");
    }
  });
});
