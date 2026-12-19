import { describe, expect, test } from "vitest";
import type { EnginePhaseState } from "@/entities/engine/model/types";
import { lastOutputOf } from "@/entities/engine/lib/lastOutput";

describe("lastOutputOf", () => {
  test.each<{ state: EnginePhaseState; expected: string | null }>([
    {
      state: {
        phase: "error",
        error: { kind: "spawnFailed", message: "", lastOutput: "stderr", evalType: null },
      },
      expected: "stderr",
    },
    { state: { phase: "exited", lastOutput: "exit" }, expected: "exit" },
    {
      state: { phase: "unresponsive", unresponsiveReason: "noAnswer", lastOutput: "stuck" },
      expected: "stuck",
    },
    { state: { phase: "idle" }, expected: null },
    { state: { phase: "initializing" }, expected: null },
    { state: { phase: "ready" }, expected: null },
  ])("$state.phase", ({ state, expected }) => {
    expect(lastOutputOf(state)).toBe(expected);
  });
});
