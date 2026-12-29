// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useFollowActiveRow } from "@/features/position-search/model/useFollowActiveRow";

function setup() {
  const scrollToRow = vi.fn();
  const view = renderHook(
    ({ index }) => {
      const follow = useFollowActiveRow(index);
      follow.listRef.current = { element: null, scrollToRow };
      return follow;
    },
    { initialProps: { index: 3 } },
  );
  return { scrollToRow, ...view };
}

test("選択した行が変わったら、その行が見える位置まですぐに動かす", () => {
  const { scrollToRow, rerender } = setup();
  rerender({ index: 9 });

  expect(scrollToRow).toHaveBeenLastCalledWith({ index: 9, align: "auto", behavior: "instant" });
});

test("一覧の高さが縮んだときだけ、選択した行を見せ直す", () => {
  const { scrollToRow, result } = setup();
  scrollToRow.mockClear();

  result.current.onResize({ height: 300 }, { height: 200 });
  result.current.onResize({ height: 200 }, { height: 200 });
  expect(scrollToRow).not.toHaveBeenCalled();

  result.current.onResize({ height: 100 }, { height: 200 });
  expect(scrollToRow).toHaveBeenCalledExactlyOnceWith({
    index: 3,
    align: "auto",
    behavior: "instant",
  });
});
