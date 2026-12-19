// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, test } from "vitest";
import { useURLParams } from "@/shared/lib/router/useURLParams";

/** モーダルを閉じる移動に、別の値を同じ1回で書く（開始のダイアログが対局のタブを開く。AC-P14） */

let search = "";

function Probe() {
  search = useLocation().search;
  const { closeModal } = useURLParams();
  return (
    <button type="button" onClick={() => closeModal({ skipReturn: true, also: { dock: "play" } })}>
      閉じる
    </button>
  );
}

afterEach(() => cleanup());

test("閉じるのと同じ移動で `also` を書く。2回に分けると、後の移動が閉じたことを打ち消す", () => {
  render(
    <MemoryRouter initialEntries={["/app?modal=game-start&dock=analysis"]}>
      <Probe />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "閉じる" }));

  const params = new URLSearchParams(search);
  expect(params.get("modal")).toBeNull();
  expect(params.get("dock")).toBe("play");
});
