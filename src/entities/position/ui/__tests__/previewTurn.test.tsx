// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { buildPreviewDataFromSfen } from "@/entities/position/lib/buildPreviewDataFromSfen";
import PositionPreviewPane from "@/entities/position/ui/PositionPreviewPane";

afterEach(cleanup);

const HIRATE_BLACK = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const HIRATE_WHITE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";

describe("プレビューの手番", () => {
  test("先手番の局面", () => {
    render(<PositionPreviewPane previewData={buildPreviewDataFromSfen(HIRATE_BLACK)} />);
    expect(screen.getByText("☗ 先手番")).toBeTruthy();
  });

  test("後手番の局面", () => {
    render(<PositionPreviewPane previewData={buildPreviewDataFromSfen(HIRATE_WHITE)} />);
    expect(screen.getByText("☖ 後手番")).toBeTruthy();
  });

  test("局面が無ければ出さない", () => {
    render(<PositionPreviewPane previewData={null} />);
    expect(document.querySelector(".position-preview__turn")?.textContent).toBe("");
  });
});
