// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import Sidebar from "@/widgets/sidebar/ui/Sidebar";

const location = { search: "" };

function LocationProbe() {
  location.search = useLocation().search;
  return null;
}

function mount(isOpen: boolean) {
  return render(
    <MemoryRouter initialEntries={["/app"]}>
      <Sidebar isOpen={isOpen}>
        <p>中身</p>
      </Sidebar>
      <LocationProbe />
    </MemoryRouter>,
  );
}

const openedModal = () => new URLSearchParams(location.search).get("modal");

beforeEach(() => adoptKeybindingsFile({ stage: "missing" }));

afterEach(() => {
  cleanup();
  forgetKeybindingsFile();
});

describe("サイドバー", () => {
  test("開いていれば中身を描く", () => {
    mount(true);

    expect(screen.getByText("中身")).toBeTruthy();
  });

  test("閉じていれば中身ごと描かない", () => {
    expect(mount(false).container.textContent).toBe("");
  });

  test.each([
    ["棋譜を検索", "file-search"],
    ["課題局面", "study-positions"],
  ])("「%s」を押すと、モーダル %s を開く", (name, modal) => {
    mount(true);

    fireEvent.click(screen.getByRole("button", { name }));

    expect(openedModal()).toBe(modal);
  });

  test("キーの割り当てがある操作だけ、説明にキーを出す", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "fileSearch.open", key: "alt+2" }],
    });
    mount(true);

    expect(screen.getByRole("button", { name: "棋譜を検索" }).title).toBe("棋譜を検索（Alt+2）");
    expect(screen.getByRole("button", { name: "課題局面" }).title).toBe("");
  });
});
