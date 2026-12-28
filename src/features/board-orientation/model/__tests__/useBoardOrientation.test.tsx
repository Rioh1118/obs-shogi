// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";

const game = { state: { loadedAbsPath: null as string | null, boardSeq: 0 } };

function loadKifu(path: string) {
  game.state.loadedAbsPath = path;
  game.state.boardSeq += 1;
}

function renameTo(path: string) {
  game.state.loadedAbsPath = path;
}

function closeKifu() {
  game.state.loadedAbsPath = null;
  game.state.boardSeq += 1;
}

vi.mock("@/entities/game", () => ({
  useGame: () => game,
}));

const { useBoardOrientation } =
  await import("@/features/board-orientation/model/useBoardOrientation");
const { useResetOrientationOnKifuChange } =
  await import("@/features/board-orientation/model/useResetOrientationOnKifuChange");

let search = "";
let isGotePov = false;
let startPovFor: (path: string | null) => "gote" | "keep" | undefined = () => undefined;
let navigationType = "";

const seenKeys: string[] = [];

function Probe() {
  const location = useLocation();
  search = location.search;
  navigationType = useNavigationType();
  if (seenKeys[seenKeys.length - 1] !== location.key) seenKeys.push(location.key);
  const orientation = useBoardOrientation();
  isGotePov = orientation.isGotePov;
  useResetOrientationOnKifuChange(startPovFor);
  return (
    <button type="button" onClick={orientation.toggle}>
      回す
    </button>
  );
}

const app = () => (
  <MemoryRouter initialEntries={["/app"]}>
    <Probe />
  </MemoryRouter>
);

function redraw(view: ReturnType<typeof render>) {
  view.rerender(app());
}

function openAndRotate(path: string) {
  const view = render(app());
  loadKifu(path);
  redraw(view);

  fireEvent.click(screen.getByRole("button", { name: "回す" }));
  expect(isGotePov).toBe(true);
  return view;
}

beforeEach(() => {
  game.state.loadedAbsPath = null;
  game.state.boardSeq = 0;
  search = "";
  isGotePov = false;
  navigationType = "";
  seenKeys.length = 0;
  startPovFor = () => undefined;
});

afterEach(() => cleanup());

describe("盤の向き", () => {
  test("棋譜ごとの向きがあれば、その棋譜が載ったときにその向きにする", () => {
    startPovFor = (path) => (path === "/ws/record.kif" ? "gote" : undefined);
    const view = render(app());

    loadKifu("/ws/record.kif");
    redraw(view);
    expect(isGotePov).toBe(true);

    loadKifu("/ws/other.kif");
    redraw(view);
    expect(isGotePov).toBe(false);
  });

  test("棋譜ごとの向きが keep なら、その棋譜が載っても向きを変えない", () => {
    startPovFor = (path) => (path === "/ws/record.kif" ? "keep" : undefined);
    const view = openAndRotate("/ws/a.kif");

    loadKifu("/ws/record.kif");
    redraw(view);

    expect(isGotePov).toBe(true);
  });

  test("回すと後手側から見る", () => {
    openAndRotate("/ws/a.kif");

    expect(search).toContain("pov=gote");
  });

  test("回しても履歴を積まない", () => {
    openAndRotate("/ws/a.kif");

    expect(navigationType).toBe("REPLACE");
  });

  test("別の棋譜が盤に載ったら向きを既定へ戻す", () => {
    const view = openAndRotate("/ws/a.kif");

    loadKifu("/ws/b.kif");
    redraw(view);

    expect(search).not.toContain("pov");
    expect(isGotePov).toBe(false);
  });

  test("盤に載っている棋譜が変わらない再描画では、向きは変わらない", () => {
    const view = openAndRotate("/ws/a.kif");

    redraw(view);
    redraw(view);

    expect(search).toContain("pov=gote");
    expect(isGotePov).toBe(true);
  });

  test("消す `pov` が無ければ、棋譜が載っても履歴を触らない", () => {
    const view = render(app());
    expect(seenKeys).toHaveLength(1);

    loadKifu("/ws/a.kif");
    redraw(view);

    expect(seenKeys).toHaveLength(1);
  });

  test("もう一度押すと先手側から見る", () => {
    openAndRotate("/ws/a.kif");

    fireEvent.click(screen.getByRole("button", { name: "回す" }));

    expect(search).not.toContain("pov");
    expect(isGotePov).toBe(false);
  });

  test("既定のまま別の棋譜が載っても、`pov` は付かず履歴も触らない", () => {
    const view = render(app());
    loadKifu("/ws/a.kif");
    redraw(view);
    expect(seenKeys).toHaveLength(1);

    loadKifu("/ws/b.kif");
    redraw(view);

    expect(search).not.toContain("pov");
    expect(seenKeys).toHaveLength(1);
  });

  test("既定のまま棋譜を閉じても、履歴を触らない", () => {
    const view = render(app());
    loadKifu("/ws/a.kif");
    redraw(view);

    closeKifu();
    redraw(view);

    expect(search).not.toContain("pov");
    expect(seenKeys).toHaveLength(1);
  });

  test("棋譜を閉じたら向きを既定へ戻す", () => {
    const view = openAndRotate("/ws/a.kif");

    closeKifu();
    redraw(view);

    expect(search).not.toContain("pov");
  });

  test("改名・移動では向きを落とさない", () => {
    const view = openAndRotate("/ws/a.kif");

    renameTo("/ws/b.kif");
    redraw(view);

    expect(search).toContain("pov=gote");
    expect(isGotePov).toBe(true);
  });

  test("既定のまま改名しても、`pov` は付かず履歴も触らない", () => {
    const view = render(app());
    loadKifu("/ws/a.kif");
    redraw(view);
    expect(seenKeys).toHaveLength(1);

    renameTo("/ws/b.kif");
    redraw(view);

    expect(search).not.toContain("pov");
    expect(seenKeys).toHaveLength(1);
  });

  test("同じ名前で載り直しても、向きを落とさない", () => {
    const view = openAndRotate("/ws/a.kif");

    loadKifu("/ws/a.kif");
    redraw(view);

    expect(search).toContain("pov=gote");
    expect(isGotePov).toBe(true);
  });

  test("同じ名前で載り直したあとの改名でも、向きを落とさない", () => {
    const view = openAndRotate("/ws/a.kif");

    loadKifu("/ws/a.kif");
    redraw(view);

    renameTo("/ws/b.kif");
    redraw(view);

    expect(search).toContain("pov=gote");
    expect(isGotePov).toBe(true);
  });

  test("閉じたあとに別の棋譜が載れば、向きは既定へ戻る", () => {
    const view = openAndRotate("/ws/a.kif");

    closeKifu();
    redraw(view);
    loadKifu("/ws/b.kif");
    redraw(view);

    expect(search).not.toContain("pov");
    expect(isGotePov).toBe(false);
  });
});
