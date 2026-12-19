// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";

import GameBoard from "@/widgets/game-board/ui/GameBoard";
import { GameProvider } from "@/entities/game";

/**
 * 駒台の脇の区画（対局の時計の置き場）。
 * 後手の脇は名前の下、先手の脇は名前の上。どちらも名前の盤から遠い側で、駒台と名前の間に割り込まない。
 */
function mount(url: string, asides: { gote?: React.ReactNode; sente?: React.ReactNode }) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <GameProvider>
        <GameBoard
          topLeft={<i data-testid="gote-hand" />}
          center={null}
          bottomRight={<i data-testid="sente-hand" />}
          goteAside={asides.gote}
          senteAside={asides.sente}
        />
      </GameProvider>
    </MemoryRouter>,
  );
}

/** 列の子を、駒台・見出し・脇の語で並べる */
function order(column: Element): string[] {
  return [...column.children].map((child) =>
    child.matches(".hand-header")
      ? "header"
      : child.matches(".game-board__aside")
        ? "aside"
        : "hand",
  );
}

afterEach(() => cleanup());

describe("駒台の脇の区画", () => {
  test("後手の脇は名前の下、先手の脇は名前の上に置く", () => {
    const { container } = mount("/app", { gote: <b>後</b>, sente: <b>先</b> });

    expect(order(container.querySelector(".game-board__hand--topLeft")!)).toEqual([
      "hand",
      "header",
      "aside",
    ]);
    expect(order(container.querySelector(".game-board__hand--bottomRight")!)).toEqual([
      "aside",
      "header",
      "hand",
    ]);
  });

  test("渡されなければ区画を出さない", () => {
    const { container } = mount("/app", {});
    expect(container.querySelector(".game-board__aside")).toBeNull();
  });

  test("盤を回したときは、脇の中身だけを回し戻す", () => {
    const upright = mount("/app", { gote: <b>後</b> }).container;
    expect(upright.querySelector(".game-board__aside--counterRotate")).toBeNull();
    cleanup();

    const rotated = mount("/app?pov=gote", { gote: <b>後</b>, sente: <b>先</b> }).container;
    expect(rotated.querySelectorAll(".game-board__aside--counterRotate")).toHaveLength(2);
  });
});
