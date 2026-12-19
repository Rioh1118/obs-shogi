import { describe, expect, test } from "vitest";
import { asStartFailure } from "@/entities/engine/lib/engineFailure";

/**
 * `invoke` が投げる値は形を信じない。Rust の `StartFailure` のほかに、IPC そのものの
 * 失敗（文字列・`Error`）と、フロントが知らない種類が来うる。**知らないものを既知の種類に
 * 読み替えると、その種類の案内（「もう一度起動」など）が合わない失敗に出る**
 */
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
