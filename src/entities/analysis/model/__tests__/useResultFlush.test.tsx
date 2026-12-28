// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useRef } from "react";

import { useResultFlush } from "@/entities/analysis/model/useResultFlush";
import { shortenWaits, waits } from "@/entities/analysis/model/waits";
import type { AnalysisResult } from "@/entities/engine";

const oneCandidate: AnalysisResult = { candidates: [{ rank: 1, pv_line: ["7g7f"] }] };

const advance = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

let restoreWaits: () => void = () => {};
beforeEach(() => {
  restoreWaits = shortenWaits();
});
afterEach(() => {
  restoreWaits();
  cleanup();
});

function mountFlush() {
  const dispatch = vi.fn();
  const view = renderHook(() => {
    const analyzing = useRef(true);
    return useResultFlush(dispatch, analyzing, () => true);
  });
  return { dispatch, flush: () => view.result.current };
}

describe("useResultFlush の間引き", () => {
  it("1周期の中に3本届いても、画面へ出すのは1回", async () => {
    const { dispatch, flush } = mountFlush();

    act(() => {
      flush().receive(oneCandidate);
      flush().receive(oneCandidate);
      flush().receive(oneCandidate);
    });
    await advance(waits().resultFlushMs * 3);

    expect(dispatch.mock.calls.filter(([a]) => a.type === "update_result")).toHaveLength(1);
  });
});
