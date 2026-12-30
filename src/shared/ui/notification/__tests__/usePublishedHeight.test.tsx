// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, test } from "vitest";
import { usePublishedHeight } from "@/shared/ui/notification/usePublishedHeight";

function Band({ property, isShown }: { property: string; isShown: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  usePublishedHeight(ref, property, isShown);
  return <div ref={ref} />;
}

afterEach(cleanup);

test("表示しているバーの数を属性に設定し、なくなったら属性を削除する", () => {
  const count = () => document.documentElement.dataset.bottomBands;
  const bands = (notice: boolean, update: boolean) => (
    <>
      <Band property="--notice-bands-h" isShown={notice} />
      <Band property="--update-band-h" isShown={update} />
    </>
  );

  const { rerender, unmount } = render(bands(false, false));
  expect(count()).toBeUndefined();

  rerender(bands(true, false));
  expect(count()).toBe("1");
  rerender(bands(true, true));
  expect(count()).toBe("2");
  rerender(bands(false, true));
  expect(count()).toBe("1");

  unmount();
  expect(count()).toBeUndefined();
});
