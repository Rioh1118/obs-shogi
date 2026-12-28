// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Sidebar from "@/widgets/sidebar/ui/Sidebar";

afterEach(() => cleanup());

describe("サイドバー", () => {
  test("開いていれば中身を描く", () => {
    render(
      <Sidebar isOpen>
        <p>中身</p>
      </Sidebar>,
    );

    expect(screen.getByText("中身")).toBeTruthy();
  });

  test("閉じていれば中身ごと描かない", () => {
    const { container } = render(
      <Sidebar isOpen={false}>
        <p>中身</p>
      </Sidebar>,
    );

    expect(container.textContent).toBe("");
  });
});
