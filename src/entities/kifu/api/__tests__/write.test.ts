import { afterEach, describe, expect, it, vi } from "vitest";
import type { JKFData } from "@/entities/kifu/model/jkf";

const calls: {
  label: string;
  path: string;
  reply: (r: { success: boolean }) => void;
  fail: (e: Error) => void;
}[] = [];

vi.mock("@/entities/kifu/api/tauri", () => {
  const mocked = {
    writeKifuToFile: (jkf: JKFData, path: string) =>
      new Promise<{ success: boolean }>((resolve, reject) => {
        calls.push({ label: jkf.header?.["label"] ?? "", path, reply: resolve, fail: reject });
      }),
  };
  return mocked satisfies typeof import("@/entities/kifu/api/tauri");
});

const { saveKifuToFile, whileKifuFilesMove, writesToFileSettled } =
  await import("@/entities/kifu/api/write");

const jkfLabeled = (label: string): JKFData => ({ header: { label }, moves: [{}] });

const settle = () => new Promise((r) => setTimeout(r, 0));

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

describe("saveKifuToFile", () => {
  it("同じファイルへの書き込みは、前の書き込みが返ってから送る", async () => {
    const first = saveKifuToFile(jkfLabeled("1手目"), "/w/s.kif", "kif");
    const second = saveKifuToFile(jkfLabeled("2手目"), "/w/s.kif", "kif");
    await settle();
    expect(calls.map((c) => c.label)).toEqual(["1手目"]);

    calls[0].reply({ success: true });
    await settle();
    expect(calls.map((c) => c.label)).toEqual(["1手目", "2手目"]);

    calls[1].reply({ success: true });
    expect(await first).toMatchObject({ success: true });
    expect(await second).toMatchObject({ success: true });
  });

  it("前の書き込みが失敗しても、次の書き込みは送る", async () => {
    const first = saveKifuToFile(jkfLabeled("前"), "/w/t.kif", "kif");
    const second = saveKifuToFile(jkfLabeled("後"), "/w/t.kif", "kif");
    await settle();
    calls[0].fail(new Error("Permission denied"));
    await settle();
    expect(calls.map((c) => c.label)).toEqual(["前", "後"]);

    calls[1].reply({ success: true });
    expect(await first).toEqual({ success: false, error: "Permission denied" });
    expect(await second).toMatchObject({ success: true });
  });

  it("前の書き込みが返った後も、実行中の書き込みがあれば、次の書き込みは待つ", async () => {
    const writes = ["1", "2"].map((label) => saveKifuToFile(jkfLabeled(label), "/w/x.kif", "kif"));
    calls[0].reply({ success: true });
    await settle();
    writes.push(saveKifuToFile(jkfLabeled("3"), "/w/x.kif", "kif"));
    await settle();
    expect(calls.map((c) => c.label)).toEqual(["1", "2"]);

    calls[1].reply({ success: true });
    await settle();
    calls[2].reply({ success: true });
    for (const write of writes) expect(await write).toMatchObject({ success: true });
  });

  it("理由のない失敗にも、表示する文を付ける", async () => {
    const write = saveKifuToFile(jkfLabeled("失敗"), "/w/y.kif", "kif");
    calls[0].reply({ success: false });
    expect(await write).toEqual({ success: false, error: "ファイル書き込みに失敗しました" });
  });

  it("別のファイルへの書き込みは待たない", async () => {
    const a = saveKifuToFile(jkfLabeled("甲"), "/w/u.kif", "kif");
    const b = saveKifuToFile(jkfLabeled("乙"), "/w/v.kif", "kif");
    await settle();
    expect(calls.map((c) => c.label)).toEqual(["甲", "乙"]);
    calls.forEach((c) => c.reply({ success: true }));
    expect(await a).toMatchObject({ success: true });
    expect(await b).toMatchObject({ success: true });
  });
});

const onlyFile = (from: string) => ({ from, includes: (path: string) => path === from });
const allUnder = (from: string) => ({
  from,
  includes: (path: string) => path.startsWith(`${from}/`),
});

describe("whileKifuFilesMove", () => {
  it("書き込みが完了しないファイルがあっても、別のファイルの移動は始める", async () => {
    const stuckWrite = saveKifuToFile(jkfLabeled("止まる"), "/w/p.kif", "kif");
    const started: string[] = [];
    const stuck = whileKifuFilesMove(onlyFile("/w/p.kif"), async () => {
      started.push("p");
    });

    await whileKifuFilesMove(onlyFile("/w/q.kif"), async () => {
      started.push("q");
    });
    expect(started).toEqual(["q"]);

    calls[0].reply({ success: true });
    expect(await stuckWrite).toMatchObject({ success: true });
    await stuck;
    expect(started).toEqual(["q", "p"]);
  });

  it.each([
    ["棋譜の後に、そのフォルダを", onlyFile("/w/d/r.kif"), allUnder("/w/d")],
    ["フォルダの後に、その中の棋譜を", allUnder("/w/d"), onlyFile("/w/d/r.kif")],
  ])("%s移動する場合は、前の移動の完了を待つ", async (_, firstPaths, secondPaths) => {
    const order: string[] = [];
    let finishFirst!: () => void;
    const first = whileKifuFilesMove(firstPaths, async () => {
      await new Promise<void>((resolve) => (finishFirst = resolve));
      order.push("1回目");
    });
    const second = whileKifuFilesMove(secondPaths, async () => {
      order.push("2回目");
    });
    await settle();
    expect(order).toEqual([]);

    finishFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(["1回目", "2回目"]);
  });

  it("移動先をもう一度移動している間に、待っていた書き込みは、最後の移動先に書く", async () => {
    const finish: (() => void)[] = [];
    const moveTo = (from: string, to: string) =>
      whileKifuFilesMove(onlyFile(from), async (setPathAfter) => {
        await new Promise<void>((resolve) => finish.push(resolve));
        setPathAfter(() => to);
      });
    const first = moveTo("/w/m.kif", "/w/n.kif");
    await settle();
    const write = saveKifuToFile(jkfLabeled("間"), "/w/m.kif", "kif");
    const second = moveTo("/w/n.kif", "/w/o.kif");
    await settle();

    finish[0]();
    await first;
    await settle();
    expect(calls).toEqual([]);

    finish[1]();
    await second;
    await settle();
    expect(calls.map((c) => c.path)).toEqual(["/w/o.kif"]);
    calls[0].reply({ success: true });
    expect(await write).toMatchObject({ success: true });
  });

  it("移動が例外で終わっても、待っていた書き込みを元のパスに書く", async () => {
    let fail!: (reason: Error) => void;
    const moving = whileKifuFilesMove(
      { from: "/w", includes: () => true },
      () => new Promise<void>((_resolve, reject) => (fail = reject)),
    );
    await settle();
    const write = saveKifuToFile(jkfLabeled("待ち"), "/w/z.kif", "kif");
    fail(new Error("移動できない"));
    await expect(moving).rejects.toThrow("移動できない");
    expect(calls.map((c) => c.path)).toEqual(["/w/z.kif"]);

    calls[0].reply({ success: true });
    expect(await write).toMatchObject({ success: true });
  });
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
