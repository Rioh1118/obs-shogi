// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useAlignToNoticeAnchor, useNoticeAnchor } from "@/shared/ui/notification/noticeAnchor";

const SPANS: Record<string, [number, number]> = {
  dock: [200, 1000],
  panel: [700, 1000],
  page: [0, 1000],
  hidden: [0, 0],
};

type AnchorProps = { name: string; kind: "sidePanel" | "workspace" | "page" };

function Anchor({ name, kind }: AnchorProps) {
  const ref = useRef<HTMLDivElement>(null);
  useNoticeAnchor(ref, { kind });
  return <div ref={ref} data-name={name} />;
}

function Band() {
  const ref = useRef<HTMLDivElement>(null);
  useAlignToNoticeAnchor(ref, true);
  return <div ref={ref} className="band" />;
}

const edges = () => {
  const { left, right } = document.querySelector<HTMLElement>(".band")!.style;
  return [left, right];
};

const anchorKind = () => document.querySelector<HTMLElement>(".band")!.dataset.noticeAnchor;

beforeEach(() => {
  vi.stubGlobal("innerWidth", 1000);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const [left, right] = SPANS[this.dataset.name ?? ""] ?? [0, 0];
    return new DOMRect(left, 0, right - left, 10);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("領域がなければウィンドウの幅にし、領域の登録と解除に従う", () => {
  const { rerender } = render(<Band />);
  expect(edges()).toEqual(["0px", "0px"]);

  rerender(
    <>
      <Band />
      <Anchor name="dock" kind="workspace" />
    </>,
  );
  expect(edges()).toEqual(["200px", "0px"]);

  rerender(
    <>
      <Band />
      <Anchor name="dock" kind="workspace" />
      <Anchor name="page" kind="page" />
    </>,
  );
  expect(edges()).toEqual(["0px", "0px"]);

  rerender(
    <>
      <Band />
      <Anchor name="dock" kind="workspace" />
    </>,
  );
  expect(edges()).toEqual(["200px", "0px"]);
});

test("パネルは、作業画面の領域を表示していない場合だけ使用する", () => {
  const { rerender } = render(
    <>
      <Band />
      <Anchor name="dock" kind="workspace" />
      <Anchor name="panel" kind="sidePanel" />
    </>,
  );
  expect(edges()).toEqual(["200px", "0px"]);

  rerender(
    <>
      <Band />
      <Anchor key="hidden" name="hidden" kind="workspace" />
      <Anchor name="panel" kind="sidePanel" />
    </>,
  );
  expect(edges()).toEqual(["700px", "0px"]);
});

test("画面全体のモーダルは、登録した順序に関係なく優先する", () => {
  render(
    <>
      <Band />
      <Anchor name="page" kind="page" />
      <Anchor name="dock" kind="workspace" />
    </>,
  );
  expect(edges()).toEqual(["0px", "0px"]);
});

test("合わせた領域の種類を属性に設定する", () => {
  const { rerender } = render(<Band />);
  expect(anchorKind()).toBe("window");

  rerender(
    <>
      <Band />
      <Anchor name="panel" kind="sidePanel" />
    </>,
  );
  expect(anchorKind()).toBe("sidePanel");

  rerender(
    <>
      <Band />
      <Anchor name="panel" kind="sidePanel" />
      <Anchor name="dock" kind="workspace" />
    </>,
  );
  expect(anchorKind()).toBe("workspace");
});
