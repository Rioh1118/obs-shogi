// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { EngineStatus } from "@/entities/analysis";
import { isTextStep } from "@/widgets/analysis-pane/lib/engineStep";
import { EngineAction } from "@/widgets/analysis-pane/ui/EngineAction";
import { EngineStatusLabel } from "@/widgets/analysis-pane/ui/EngineStatusLabel";

/** ボタンの説明は「文言（キー）」。キーは割り当てで変わるので、文言で探す */
const keyed = (text: string) => new RegExp(`^${text}(（.+）)?$`);

/** 操作列の語とボタン（`docs/spec/features/engine-standardization.md` の「エンジンの状態」） */
const statusText = (container: HTMLElement) =>
  container.querySelector(".analysis-controls__status")?.textContent;

const notice = {
  tier: "danger" as const,
  title: "エンジンが終了しました",
  body: "再起動してください。",
  retry: true,
  startFailure: false,
};

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("操作列の語", () => {
  test("待機中は経過時間を出さない", () => {
    const { container } = render(<EngineStatusLabel status="standing-by" currentSfen="P1" />);
    expect(statusText(container)).toBe("待機中");
  });

  test.each([
    ["no-engine", "エンジンなし"],
    ["starting", "起動中…"],
    ["failed", "起動失敗"],
    ["cancelled", "起動を中止しました"],
  ] as const)("%s は語だけで、経過時間が残らない", (status, word) => {
    const { container } = render(<EngineStatusLabel status={status} currentSfen="P1" />);
    expect(statusText(container)).toBe(word);
  });

  test("応答なしは語だけで、経過時間が残らない", () => {
    const { container } = render(<EngineStatusLabel status="unresponsive" currentSfen="P1" />);
    expect(statusText(container)).toBe("応答なし");
  });

  test("エンジン終了は語だけで、経過時間が残らない", () => {
    const { container } = render(<EngineStatusLabel status="exited" currentSfen="P1" />);
    expect(statusText(container)).toBe("エンジン終了");
  });

  test("検討中は時間が進み、局面が変わると 0 に戻る", () => {
    vi.useFakeTimers();
    const view = render(<EngineStatusLabel status="analyzing" currentSfen="P1" />);
    act(() => void vi.advanceTimersByTime(3000));
    expect(statusText(view.container)).toBe("検討中3s");

    view.rerender(<EngineStatusLabel status="analyzing" currentSfen="P2" />);
    expect(statusText(view.container)).toBe("検討中0s");

    act(() => void vi.advanceTimersByTime(1000));
    expect(statusText(view.container)).toBe("検討中1s");
  });

  test("1分を超えたら分と秒で出す", () => {
    vi.useFakeTimers();
    const view = render(<EngineStatusLabel status="analyzing" currentSfen="P1" />);
    act(() => void vi.advanceTimersByTime(61_000));

    expect(statusText(view.container)).toBe("検討中1m 1s");
  });

  test("検討完了は止まった時点の値で止まる", () => {
    vi.useFakeTimers();
    const view = render(<EngineStatusLabel status="analyzing" currentSfen="P1" />);
    act(() => void vi.advanceTimersByTime(2000));

    view.rerender(<EngineStatusLabel status="finished" currentSfen="P1" />);
    act(() => void vi.advanceTimersByTime(5000));

    expect(statusText(view.container)).toBe("検討完了2s");
  });
});

/** 定跡にある局面でエンジンが読まずに定跡の手だけを出している間は、読んでいると受け取れる語を出さない */
describe("定跡の手だけを出している間の語", () => {
  test.each(["analyzing", "finished"] as const)(
    "%s でも定跡手と言い、経過時間を出さない",
    (status) => {
      vi.useFakeTimers();
      const view = render(<EngineStatusLabel status={status} fromBook currentSfen="P1" />);
      act(() => void vi.advanceTimersByTime(3000));

      expect(statusText(view.container)).toBe("定跡手");
    },
  );

  test("検討していない間は、定跡の手でも待機中のまま", () => {
    const { container } = render(
      <EngineStatusLabel status="standing-by" fromBook currentSfen="P1" />,
    );
    expect(statusText(container)).toBe("待機中");
  });
});

describe("語を押して出す文", () => {
  test("押すと文と設定のボタンと最後の出力が出て、外を押すと閉じる", () => {
    const onOpenSettings = vi.fn();
    render(
      <EngineStatusLabel
        status="exited"
        currentSfen="P1"
        notice={notice}
        lastOutput="stderr: failed to read nn.bin"
        onOpenSettings={onOpenSettings}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "エンジン終了" }));
    expect(screen.getByText("再起動してください。")).toBeTruthy();
    expect(screen.getByText("stderr: failed to read nn.bin")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "設定を開く" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("Escape で閉じる", () => {
    render(<EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />);
    fireEvent.click(screen.getByRole("button", { name: "エンジン終了" }));

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("サーフェスの外を押すと閉じ、サーフェスの中を押しても閉じない", () => {
    render(<EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />);
    fireEvent.click(screen.getByRole("button", { name: "エンジン終了" }));

    fireEvent.pointerDown(screen.getByText("再起動してください。"));
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // ウィンドウを掴む帯を押すと、Tauri が document の mousedown を止める（tauri の drag.js）。
  // 外の押下を mousedown で聞いていると、帯を押しても閉じない
  test("document の mousedown が止められても、外を押せば閉じる", () => {
    const stop = (event: Event) => event.stopImmediatePropagation();
    document.addEventListener("mousedown", stop);
    try {
      render(<EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />);
      fireEvent.click(screen.getByRole("button", { name: "エンジン終了" }));

      fireEvent.pointerDown(document.body);
      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      document.removeEventListener("mousedown", stop);
    }
  });

  test("開いた語をもう一度押すと閉じる", () => {
    render(<EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />);
    const word = screen.getByRole("button", { name: "エンジン終了" });

    fireEvent.click(word);
    fireEvent.pointerDown(word);
    fireEvent.click(word);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("文が消えたら閉じ、次の失敗で勝手に開かない", () => {
    const view = render(<EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />);
    fireEvent.click(screen.getByRole("button", { name: "エンジン終了" }));

    view.rerender(<EngineStatusLabel status="analyzing" currentSfen="P1" notice={null} />);
    view.rerender(<EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("出力が無ければ出力の欄を出さない", () => {
    const { container } = render(
      <EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "エンジン終了" }));
    expect(container.querySelector(".engine-status-detail__output")).toBeNull();
  });

  test("文が無い状態の語は押せない", () => {
    render(<EngineStatusLabel status="analyzing" currentSfen="P1" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("語を押して出す文の置き場所", () => {
  const BOX = { width: 440, height: 200 };

  const openAt = (y: number) => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(BOX.width);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(BOX.height);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(BOX.height);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(BOX.height);
    render(<EngineStatusLabel status="exited" currentSfen="P1" notice={notice} />);
    const word = screen.getByRole("button", { name: "エンジン終了" });
    vi.spyOn(word, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: window.innerWidth - 120, y, width: 60, height: 20 }),
    );
    fireEvent.click(word);
    return screen.getByRole("dialog");
  };
  const openNearRightEdge = () => openAt(window.innerHeight - 30);

  afterEach(() => vi.restoreAllMocks());

  test("語がウィンドウの右寄りでも、文の右端がウィンドウの中に収まる", () => {
    const box = openNearRightEdge();
    const left = Number.parseFloat(box.style.left);
    expect(left + BOX.width).toBeLessThanOrEqual(window.innerWidth);
  });

  test("文はドックの語の上に出る", () => {
    const box = openNearRightEdge();
    const top = Number.parseFloat(box.style.top);
    expect(top + BOX.height).toBeLessThanOrEqual(window.innerHeight - 30);
  });

  test("語の下に入る空きがあっても、文は語の上に出る", () => {
    const y = window.innerHeight / 2;
    const box = openAt(y);
    const top = Number.parseFloat(box.style.top);
    expect(top + BOX.height).toBeLessThanOrEqual(y);
  });

  test("ウィンドウの大きさが変わったら閉じる", () => {
    openNearRightEdge();
    fireEvent(window, new Event("resize"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("操作列の時計の持ち越し", () => {
  test("待機中を挟んだら、すぐ終わった回に前回の値を出さない", () => {
    vi.useFakeTimers();
    const view = render(<EngineStatusLabel status="analyzing" currentSfen="P1" />);
    act(() => void vi.advanceTimersByTime(4000));

    view.rerender(<EngineStatusLabel status="standing-by" currentSfen="P1" />);
    view.rerender(<EngineStatusLabel status="finished" currentSfen="P1" />);

    expect(statusText(view.container)).toBe("検討完了0s");
  });
});

describe("語のボタンになる状態", () => {
  const STATUSES: EngineStatus[] = [
    "no-engine",
    "starting",
    "standing-by",
    "analyzing",
    "finished",
    "unresponsive",
    "exited",
    "failed",
    "cancelled",
  ];

  /** 食い違うと、語のボタンが記号の間に出るか、操作列から消える */
  test.each(STATUSES.flatMap((status) => [true, false].map((slow) => [status, slow] as const)))(
    "%s（起動が長引いた: %s）で、`isTextStep` と出るボタンが合う",
    (status, slowStart) => {
      const { container } = render(
        <EngineAction
          status={status}
          isAnalyzing={false}
          stopping={false}
          canStart
          retry
          slowStart={slowStart}
          onToggle={vi.fn()}
          onRestart={vi.fn()}
          onOpenSettings={vi.fn()}
          onCancelStart={vi.fn()}
        />,
      );

      const isIcon = container.querySelector(".analysis-controls__iconBtn") !== null;
      expect(isTextStep(status, slowStart)).toBe(!isIcon);
    },
  );
});

describe("▶ の位置のボタン", () => {
  const handlers = () => ({
    retry: true,
    slowStart: false,
    onToggle: vi.fn(),
    onRestart: vi.fn(),
    onOpenSettings: vi.fn(),
    onCancelStart: vi.fn(),
  });

  test("エンジンが無ければ ▶ を押せない", () => {
    render(
      <EngineAction
        status="no-engine"
        isAnalyzing={false}
        stopping={false}
        canStart
        {...handlers()}
      />,
    );
    expect((screen.getByTitle(keyed("検討を開始")) as HTMLButtonElement).disabled).toBe(true);
  });

  test("検討していなければ ▶、局面が無ければ押せない", () => {
    render(
      <EngineAction
        status="standing-by"
        isAnalyzing={false}
        stopping={false}
        canStart={false}
        {...handlers()}
      />,
    );
    expect((screen.getByTitle(keyed("検討を開始")) as HTMLButtonElement).disabled).toBe(true);
  });

  test("中断を頼んだ後は、語が検討中のまま ■ を押せない", () => {
    render(<EngineAction status="analyzing" isAnalyzing stopping canStart {...handlers()} />);
    expect((screen.getByTitle(keyed("検討を中断")) as HTMLButtonElement).disabled).toBe(true);
  });

  test.each(["failed", "cancelled"] as const)("%s はもう一度起動になる", (status) => {
    const on = handlers();
    render(<EngineAction status={status} isAnalyzing stopping={false} canStart {...on} />);

    fireEvent.click(screen.getByRole("button", { name: "もう一度起動" }));
    expect(on.onRestart).toHaveBeenCalledTimes(1);
  });

  test("押しても直らない種類は設定を開くになる", () => {
    const on = { ...handlers(), retry: false };
    render(<EngineAction status="failed" isAnalyzing={false} stopping={false} canStart {...on} />);

    expect(screen.queryByRole("button", { name: "もう一度起動" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "設定を開く" }));
    expect(on.onOpenSettings).toHaveBeenCalledTimes(1);
  });

  test("起動が長引いたら起動を中止するになる", () => {
    const on = { ...handlers(), slowStart: true };
    render(<EngineAction status="starting" isAnalyzing stopping={false} canStart {...on} />);

    fireEvent.click(screen.getByRole("button", { name: "起動を中止" }));
    expect(on.onCancelStart).toHaveBeenCalledTimes(1);
  });

  test("起動が長引いた後でも、読み始めたら ■ に戻る", () => {
    const on = { ...handlers(), slowStart: true };
    render(<EngineAction status="analyzing" isAnalyzing stopping={false} canStart {...on} />);

    expect(screen.queryByRole("button", { name: "起動を中止" })).toBeNull();
    expect(screen.getByTitle(keyed("検討を中断"))).toBeTruthy();
  });

  test("起動中は ▶ のままで、押すと ■ の意思が立つ", () => {
    const on = handlers();
    render(
      <EngineAction status="starting" isAnalyzing={false} stopping={false} canStart {...on} />,
    );

    fireEvent.click(screen.getByTitle(keyed("検討を開始")));
    expect(on.onToggle).toHaveBeenCalledTimes(1);
  });

  test("検討完了は ■ で、押すと中断する", () => {
    const on = handlers();
    render(<EngineAction status="finished" isAnalyzing stopping={false} canStart {...on} />);

    fireEvent.click(screen.getByTitle(keyed("検討を中断")));
    expect(on.onToggle).toHaveBeenCalledTimes(1);
  });

  test.each(["exited", "unresponsive"] as const)("%s は再起動になり、■ が残らない", (status) => {
    const on = handlers();
    render(<EngineAction status={status} isAnalyzing stopping={false} canStart {...on} />);

    expect(screen.queryByTitle(keyed("検討を中断"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "再起動" }));
    expect(on.onRestart).toHaveBeenCalledTimes(1);
  });
});
