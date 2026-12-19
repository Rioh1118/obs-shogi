// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { pendingWork, trackFileWrite, useUnsavedInput } from "@/shared/lib/pendingWork";

afterEach(cleanup);

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("trackFileWrite", () => {
  test("終わるまで数え、成功しても失敗しても数えから外す", async () => {
    const a = deferred();
    const b = deferred();
    const tracked = [trackFileWrite(a.promise), trackFileWrite(b.promise).catch(() => {})];
    const [first, second] = pendingWork().writes;
    expect(second).toBeGreaterThan(first);

    a.resolve();
    b.reject(new Error("boom"));
    await Promise.all(tracked);

    expect(pendingWork().writes).toEqual([]);
  });

  test("渡した約束の結果と失敗をそのまま返す", async () => {
    await expect(trackFileWrite(Promise.resolve(7))).resolves.toBe(7);
    await expect(trackFileWrite(Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });
});

describe("useUnsavedInput", () => {
  function Input({ name }: { name: string | null }) {
    useUnsavedInput(name);
    return null;
  }

  test("描いている間だけ名前を届け、null に戻すか外れると消える", () => {
    const view = render(<Input name="貼った棋譜" />);
    expect(pendingWork().unsavedInputs).toEqual(["貼った棋譜"]);

    view.rerender(<Input name={null} />);
    expect(pendingWork().unsavedInputs).toEqual([]);

    view.rerender(<Input name="組んだ局面" />);
    view.unmount();
    expect(pendingWork().unsavedInputs).toEqual([]);
  });

  test("同じ名前は1つにまとめる", () => {
    render(
      <>
        <Input name="コメントの書きかけ" />
        <Input name="コメントの書きかけ" />
        <Input name="組んだ局面" />
      </>,
    );
    expect(pendingWork().unsavedInputs).toEqual(["コメントの書きかけ", "組んだ局面"]);
  });
});
