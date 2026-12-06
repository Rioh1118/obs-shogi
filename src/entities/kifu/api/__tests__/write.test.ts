import { afterEach, describe, expect, it, vi } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";

const calls: {
  label: string;
  reply: (r: { success: boolean }) => void;
  fail: (e: Error) => void;
}[] = [];

vi.mock("../tauri", () => {
  const mocked = {
    writeKifuToFile: (jkf: JKFData) =>
      new Promise<{ success: boolean }>((resolve, reject) => {
        calls.push({ label: jkf.header?.["label"] ?? "", reply: resolve, fail: reject });
      }),
  };
  return mocked satisfies typeof import("../tauri");
});

const { saveKifuToFile, writesToFileSettled } = await import("../write");

const jkfLabeled = (label: string): JKFData => ({ header: { label }, moves: [{}] });

/** 待っている Promise の続きを全部走らせる */
const settle = () => new Promise((r) => setTimeout(r, 0));

/** 約束が返ったかを、返るのを待たずに見る */
function watch(p: Promise<unknown>): { done: boolean } {
  const state = { done: false };
  void p.then(() => {
    state.done = true;
  });
  return state;
}

afterEach(() => {
  calls.length = 0;
});

describe("writesToFileSettled", () => {
  it("呼んだ時点で走っている同じファイルへの書き込みが、全部返るまで返らない", async () => {
    const first = saveKifuToFile(jkfLabeled("コメント1"), "/w/a.kif", "kif");
    const second = saveKifuToFile(jkfLabeled("コメント2"), "/w/a.kif", "kif");
    const waited = watch(writesToFileSettled("/w/a.kif"));

    calls[0].reply({ success: true });
    await settle();
    expect(waited.done).toBe(false);

    calls[1].reply({ success: true });
    await settle();
    expect(waited.done).toBe(true);
    expect(await first).toMatchObject({ success: true });
    expect(await second).toMatchObject({ success: true });
  });

  it("走っている書き込みが失敗しても返る", async () => {
    const write = saveKifuToFile(jkfLabeled("前"), "/w/b.kif", "kif");
    const waited = watch(writesToFileSettled("/w/b.kif"));

    calls[0].fail(new Error("Permission denied"));
    await settle();
    expect(waited.done).toBe(true);
    expect(await write).toEqual({ success: false, error: "Permission denied" });
  });

  it("別のファイルへの書き込みと、呼んだ後に始まった書き込みは待たない", async () => {
    const other = saveKifuToFile(jkfLabeled("別"), "/w/other.kif", "kif");
    const waited = watch(writesToFileSettled("/w/c.kif"));
    const later = saveKifuToFile(jkfLabeled("後"), "/w/c.kif", "kif");
    await settle();
    expect(waited.done).toBe(true);

    calls.forEach((c) => c.reply({ success: true }));
    expect(await other).toMatchObject({ success: true });
    expect(await later).toMatchObject({ success: true });
  });

  it("書き込みが返った後に呼ぶと、すぐ返る", async () => {
    const write = saveKifuToFile(jkfLabeled("済み"), "/w/d.kif", "kif");
    calls[0].reply({ success: true });
    expect(await write).toMatchObject({ success: true });

    const waited = watch(writesToFileSettled("/w/d.kif"));
    await settle();
    expect(waited.done).toBe(true);
  });
});
