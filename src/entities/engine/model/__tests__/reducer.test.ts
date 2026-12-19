import { describe, expect, test } from "vitest";
import { initialState, reducer } from "@/entities/engine/model/reducer";
import type { EngineAction, EngineState } from "@/entities/engine/model/types";

const RUNNING: EngineState = {
  phase: "ready",
  engineInfo: { name: "engine", author: "author", options: [] },
  activeRuntime: { enginePath: "/engine", evalPath: null, book: null, values: {} },
  startWarnings: [],
};

describe("エンジンの状態が遷移すると、前の状態だけが持つ欄は残らない", () => {
  test("応答なしから戻ると、理由と最後の出力が消え、プロセスの情報は残る", () => {
    const unresponsive = reducer(RUNNING, {
      type: "engine_unresponsive",
      payload: { reason: "noAnswer", lastOutput: "last line" },
    });
    const answered = reducer(unresponsive, { type: "engine_answered" });

    expect(answered).toEqual(RUNNING);
  });

  test("起動の失敗から起動し直すと、失敗の値が消える", () => {
    const failed = reducer(initialState, {
      type: "initialize_error",
      payload: { kind: "spawnFailed", message: "", lastOutput: "stderr", evalType: null },
    });
    const restarting = reducer(failed, { type: "initialize_start" });

    expect(restarting).toEqual({ ...initialState, phase: "initializing" });
  });
});

describe("プロセスが無くなる遷移では、プロセスの情報を残さない", () => {
  const withWarnings: EngineState = {
    ...RUNNING,
    startWarnings: [{ kind: "clamped", name: "Hash", value: "16" }],
  };

  test.each<[string, EngineAction]>([
    [
      "起動の失敗",
      {
        type: "initialize_error",
        payload: { kind: "spawnFailed", message: "", lastOutput: null, evalType: null },
      },
    ],
    ["エンジンの終了", { type: "engine_exited", payload: null }],
    ["止める", { type: "shutdown" }],
  ])("%s", (_name, action) => {
    const next = reducer(withWarnings, action);

    expect(next.engineInfo).toBeNull();
    expect(next.activeRuntime).toBeNull();
    expect(next.startWarnings).toEqual([]);
  });
});
