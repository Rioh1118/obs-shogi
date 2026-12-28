import { describe, expect, it } from "vitest";

import { reducer } from "@/entities/file-tree/model/reducer";
import type { FileTreeState } from "@/entities/file-tree/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";

const OPENED: JKFData = { header: {}, moves: [{}, {}] };

const base = {
  fileTree: null,
  selectedNode: null,
  activeKifuPath: null,
  jkfData: null,
  kifuFormat: null,
  expandedNodes: new Set<string>(),
  isLoading: false,
  menu: null,
  renamingPath: null,
  creatingDirParentPath: null,
  error: null,
  kifuError: null,
  conflict: null,
} as unknown as FileTreeState;

const opened = reducer(base, {
  type: "kifu_opened",
  payload: { path: "/ws/a.kif", jkfData: OPENED, format: "kif" },
});

describe("開いた棋譜の参照の同一性", () => {
  it("改名・移動でパスが張り替わっても、同じ参照を持ち越す", () => {
    const renamed = reducer(opened, {
      type: "active_kifu_reconciled",
      payload: { path: "/ws/b.kif" },
    });

    expect(renamed.activeKifuPath).toBe("/ws/b.kif");
    expect(renamed.jkfData).toBe(OPENED);
  });

  it("親フォルダごと移しても、同じ参照を持ち越す", () => {
    const moved = reducer(opened, {
      type: "active_kifu_reconciled",
      payload: { path: "/ws/移動先/a.kif" },
    });

    expect(moved.jkfData).toBe(OPENED);
  });

  it("開き直したら別の参照になる", () => {
    const reread: JKFData = { header: {}, moves: [{}, {}] };

    const reopened = reducer(opened, {
      type: "kifu_opened",
      payload: { path: "/ws/a.kif", jkfData: reread, format: "kif" },
    });

    expect(reopened.jkfData).toBe(reread);
    expect(reopened.jkfData).not.toBe(OPENED);
  });

  it("棋譜を閉じたら参照を落とす", () => {
    expect(reducer(opened, { type: "kifu_closed" }).jkfData).toBeNull();
  });

  it("張り替え先が無ければ参照を落とす", () => {
    const closed = reducer(opened, {
      type: "active_kifu_reconciled",
      payload: { path: null },
    });

    expect(closed.jkfData).toBeNull();
  });
});
