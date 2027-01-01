// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { PositionHit } from "@/entities/search";
import { KifuCache } from "@/features/position-search/model/kifuCache";
import { PositionHitItem } from "@/features/position-search/ui/PositionHitItem";
import { sidePanelMarker } from "@/shared/ui/side-panel/focusInPanel";

afterEach(cleanup);

const HIT: PositionHit = {
  occ: { fileId: 1, gen: 1, nodeId: 1 },
  cursor: { tesuu: 1, forkPointers: [] },
};

function listWith(activeIndex: number, isRowShown = true) {
  return (
    <>
      <div role="listbox" tabIndex={-1}>
        {isRowShown && (
          <PositionHitItem
            index={0}
            style={{}}
            ariaAttributes={{ "aria-posinset": 1, "aria-setsize": 2, role: "listitem" }}
            hits={[HIT, HIT]}
            activeIndex={activeIndex}
            loadedAbsPath={null}
            rootDir="/root"
            resolveAbsPath={() => "/root/1.kif"}
            kifuCache={new KifuCache()}
            onSelect={() => {}}
            onAccept={() => {}}
          />
        )}
      </div>
      <input />
    </>
  );
}

test("表示していない行へ選択が移ったら、フォーカスを一覧に預ける", () => {
  const { rerender } = render(listWith(0));
  expect(document.activeElement).toBe(screen.getByRole("option"));

  rerender(listWith(1));

  expect(document.activeElement).toBe(screen.getByRole("listbox"));
});

test("行にフォーカスが無ければ、選択が移ってもフォーカスを動かさない", () => {
  const { rerender } = render(listWith(0));
  screen.getByRole("textbox").focus();

  rerender(listWith(1));

  expect(document.activeElement).toBe(screen.getByRole("textbox"));
});

test("選択している行がスクロールで DOM からなくなったら、フォーカスを一覧に預ける", () => {
  const { rerender } = render(listWith(0));

  rerender(listWith(0, false));

  expect(document.activeElement).toBe(screen.getByRole("listbox"));
});

test("フォーカスが無い行が DOM からなくなっても、フォーカスを動かさない", () => {
  const { rerender } = render(listWith(1));
  screen.getByRole("textbox").focus();

  rerender(listWith(1, false));

  expect(document.activeElement).toBe(screen.getByRole("textbox"));
});

test("作業画面の隣のパネルでは、フォーカスがパネルの外にある場合に、選択した行へフォーカスを移動しない", () => {
  const inPanel = (activeIndex: number) => (
    <>
      <section {...sidePanelMarker} aria-label="パネル" tabIndex={-1}>
        {listWith(activeIndex)}
      </section>
      <button type="button">盤</button>
    </>
  );
  const { rerender } = render(inPanel(1));
  screen.getByRole("button", { name: "盤" }).focus();

  rerender(inPanel(0));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "盤" }));

  rerender(inPanel(1));
  screen.getByRole("region", { name: "パネル" }).focus();
  rerender(inPanel(0));
  expect(document.activeElement).toBe(screen.getByRole("option"));
});
