// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";

import { useScrollMore } from "@/shared/lib/useScrollMore";

/** 下に続きがあるかの目印。happy-dom は寸法が0なので、箱と中身の高さを差し替える */

const size = { scrollHeight: 0, clientHeight: 100 };

function List() {
  const ref = useScrollMore<HTMLDivElement>();
  return <div ref={ref} data-testid="list" />;
}

/** 読み込みの間だけ箱を外す一覧（`EngineTab`）の形 */
let setShown: (shown: boolean) => void = () => {};
function Remounting() {
  const [shown, set] = useState(true);
  setShown = set;
  const ref = useScrollMore<HTMLDivElement>();
  return shown ? <div ref={ref} data-testid="list" /> : <p>読み込み中</p>;
}

function mount(scrollHeight: number) {
  size.scrollHeight = scrollHeight;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    () => size.scrollHeight,
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    () => size.clientHeight,
  );
  return render(<List />);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const hasMore = (view: ReturnType<typeof mount>) =>
  view.getByTestId("list").hasAttribute("data-more");

describe("useScrollMore", () => {
  test("下に続きがあれば付ける", () => {
    expect(hasMore(mount(200))).toBe(true);
  });

  test.each([100, 108])("入りきっていれば（中身 %i）付けない", (scrollHeight) => {
    expect(hasMore(mount(scrollHeight))).toBe(false);
  });

  test("端まで送ると外し、戻すと付ける", () => {
    const view = mount(200);
    const list = view.getByTestId("list");

    list.scrollTop = 100;
    fireEvent.scroll(list);
    expect(hasMore(view)).toBe(false);

    list.scrollTop = 0;
    fireEvent.scroll(list);
    expect(hasMore(view)).toBe(true);
  });

  test("行が増えたら、描き直したときに見直す", () => {
    const view = mount(100);
    expect(hasMore(view)).toBe(false);

    size.scrollHeight = 200;
    view.rerender(<List />);

    expect(hasMore(view)).toBe(true);
  });

  // 中の閉じられる節を開くと、描き直すのは中身の部品だけで、箱を持つ部品は描き直さない
  test("中身の要素が増えたら、描き直さなくても見直す", async () => {
    const view = mount(100);
    expect(hasMore(view)).toBe(false);

    size.scrollHeight = 200;
    await act(async () => {
      view.getByTestId("list").append(document.createElement("p"));
    });

    expect(hasMore(view)).toBe(true);
  });

  test("箱を外して付け直したら、付け直した箱を見る", () => {
    size.scrollHeight = 200;
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
      () => size.scrollHeight,
    );
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
      () => size.clientHeight,
    );
    const view = render(<Remounting />);
    act(() => setShown(false));
    act(() => setShown(true));

    const list = view.getByTestId("list");
    list.scrollTop = 100;
    fireEvent.scroll(list);

    expect(list.hasAttribute("data-more")).toBe(false);
  });

  test("消えた後は聞かない", () => {
    const view = mount(200);
    const list = view.getByTestId("list");
    view.unmount();

    list.scrollTop = 100;
    fireEvent.scroll(list);

    expect(list.hasAttribute("data-more")).toBe(true);
  });
});
