import { describe, expect, test } from "vitest";
import { ENGINE_START_FAILURE_NOTICES, engineFailureNoticeOf } from "../engineNotices";
import type { EngineStartFailure } from "../engineFailure";

const QUIET = {
  phase: "ready",
  error: null,
  unresponsiveReason: null,
  presetIncomplete: false,
} as const;

function failure(kind: EngineStartFailure["kind"]): EngineStartFailure {
  return { kind, message: "", lastOutput: null, evalType: null };
}

describe("engineFailureNoticeOf", () => {
  test("文を出す状態でなければ null", () => {
    expect(engineFailureNoticeOf(QUIET)).toBeNull();
    expect(engineFailureNoticeOf({ ...QUIET, phase: "idle" })).toBeNull();
    expect(engineFailureNoticeOf({ ...QUIET, phase: "initializing" })).toBeNull();
  });

  test("起動の失敗は種類ごとの表から組み、ボタンの語を起動の失敗にする", () => {
    const { tier, body, retry } = ENGINE_START_FAILURE_NOTICES.invalidValue;

    expect(
      engineFailureNoticeOf({ ...QUIET, phase: "error", error: failure("invalidValue") }),
    ).toEqual({
      tier,
      title: "エンジンを起動できませんでした",
      body,
      retry,
      startFailure: true,
    });
  });

  test("評価関数の型が合わなければ型を添え、同じ型の実行ファイルを選ぶよう言って終える（AC-E6）", () => {
    const notice = engineFailureNoticeOf({
      ...QUIET,
      phase: "error",
      error: { ...failure("evalTypeMismatch"), evalType: "HalfKA2 1024x2" },
    });

    expect(notice?.body).toBe(
      "評価関数の型（HalfKA2 1024x2）がこのエンジンと合いません。" +
        "「設定」の「エンジン管理」タブで、評価関数と同じ型の実行ファイルを選択してください。",
    );
    expect(notice?.retry).toBe(true);
    // 型を読めなければ型を出さずに言う
    expect(
      engineFailureNoticeOf({ ...QUIET, phase: "error", error: failure("evalTypeMismatch") })?.body,
    ).toBe(ENGINE_START_FAILURE_NOTICES.evalTypeMismatch.body);
  });

  test("失敗の値が欠けていても unknown の文を出す", () => {
    expect(engineFailureNoticeOf({ ...QUIET, phase: "error" })?.body).toBe(
      ENGINE_START_FAILURE_NOTICES.unknown.body,
    );
  });

  /** Rust の `other` とフロントの `unknown` は、どちらも原因を言えない失敗 */
  test("原因を言えない2種類は同じ案内を出す", () => {
    expect(ENGINE_START_FAILURE_NOTICES.other).toEqual(ENGINE_START_FAILURE_NOTICES.unknown);
  });

  test("プロセスが終わったら、もう一度起動を出す", () => {
    expect(engineFailureNoticeOf({ ...QUIET, phase: "exited" })).toMatchObject({
      tier: "danger",
      title: "エンジンが終了しました",
      retry: true,
      startFailure: false,
    });
  });

  test("指示が通らない文は理由で変わり、理由が欠けたら応答なしの文になる", () => {
    const unwritable = engineFailureNoticeOf({
      ...QUIET,
      phase: "unresponsive",
      unresponsiveReason: "unwritable",
    });
    const missing = engineFailureNoticeOf({ ...QUIET, phase: "unresponsive" });

    expect(unwritable).toMatchObject({ title: "エンジンに指示を送信できません", retry: true });
    expect(missing).toMatchObject({ title: "エンジンが中断の指示に応答しません", retry: true });
  });

  test("プリセットが未完成なら再起動を出さず、エンジンの状態の文を優先する", () => {
    expect(
      engineFailureNoticeOf({ ...QUIET, phase: "idle", presetIncomplete: true }),
    ).toMatchObject({ tier: "warning", retry: false, startFailure: true });
    expect(
      engineFailureNoticeOf({ ...QUIET, phase: "exited", presetIncomplete: true })?.title,
    ).toBe("エンジンが終了しました");
  });
});
