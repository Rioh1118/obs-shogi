import { describe, expect, test } from "vitest";
import { asStartFailure } from "@/entities/engine/lib/engineFailure";

describe("asStartFailure", () => {
  test("Rust の StartFailure はそのまま読む", () => {
    expect(asStartFailure({ kind: "notUsi", message: "no usiok" })).toEqual({
      kind: "notUsi",
      message: "no usiok",
      lastOutput: null,
      evalType: null,
    });
  });

  test("エンジンの最後の出力を読む", () => {
    const failure = asStartFailure({
      kind: "exitedEarly",
      message: "x",
      lastOutput: "stderr: boom",
    });
    expect(failure.lastOutput).toBe("stderr: boom");
  });

  test("評価関数の型を読む（型が合わなかった失敗に付く）", () => {
    const failure = asStartFailure({
      kind: "evalTypeMismatch",
      message: "x",
      lastOutput: "Error! : failed to read nn.bin : FileMissMatch",
      evalType: "HalfKA2 1024x2",
    });
    expect(failure.kind).toBe("evalTypeMismatch");
    expect(failure.evalType).toBe("HalfKA2 1024x2");
  });

  test("知らない種類は unknown に落とす", () => {
    expect(asStartFailure({ kind: "futureKind", message: "x" }).kind).toBe("unknown");
    expect(asStartFailure({ kind: 3, message: "x" }).kind).toBe("unknown");
  });

  test("形の違う値は unknown で、理由の文字列は残す", () => {
    expect(asStartFailure("Command start_analysis_engine not found")).toEqual({
      kind: "unknown",
      message: "Command start_analysis_engine not found",
      lastOutput: null,
      evalType: null,
    });
    expect(asStartFailure(new Error("ipc closed"))).toEqual({
      kind: "unknown",
      message: "ipc closed",
      lastOutput: null,
      evalType: null,
    });
    expect(asStartFailure(null).kind).toBe("unknown");
  });
});
