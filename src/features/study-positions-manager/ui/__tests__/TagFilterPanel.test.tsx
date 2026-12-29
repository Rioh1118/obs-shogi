// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TagFilterPanel from "@/features/study-positions-manager/ui/TagFilterPanel";

afterEach(cleanup);

function renderPanel() {
  const onClose = vi.fn();
  render(
    <TagFilterPanel
      contextualTags={[]}
      frequentTags={["矢倉"]}
      selectedTags={[]}
      onToggleTag={vi.fn()}
      onClose={onClose}
    />,
  );
  return { input: screen.getByPlaceholderText<HTMLInputElement>("タグを検索"), onClose };
}

test("Esc は、語があれば消し、無ければパネルを閉じる", () => {
  const { input, onClose } = renderPanel();
  fireEvent.change(input, { target: { value: "矢" } });

  fireEvent.keyDown(input, { key: "Escape" });
  expect(input.value).toBe("");
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("変換を取り消す Esc では、語も消さず、パネルも閉じない", () => {
  const { input, onClose } = renderPanel();
  fireEvent.change(input, { target: { value: "矢" } });

  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  fireEvent.keyDown(input, { key: "Escape", keyCode: 229 });

  expect(input.value).toBe("矢");
  expect(onClose).not.toHaveBeenCalled();
});

test("開いたら、タグを検索する欄にフォーカスを移す", () => {
  const { input } = renderPanel();

  expect(document.activeElement).toBe(input);
});

test("語は候補だけを大文字小文字を区別せずに絞り、選択中のタグは残す", () => {
  render(
    <TagFilterPanel
      contextualTags={["Aigakari", "矢倉"]}
      frequentTags={["矢倉", "aigakari-2", "角換わり"]}
      selectedTags={["角換わり"]}
      onToggleTag={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  fireEvent.change(screen.getByPlaceholderText("タグを検索"), { target: { value: "AIGA" } });

  const chips = screen
    .getAllByRole("button")
    .filter((button) => button.className.includes("tag-panel__chip"))
    .map((button) => button.textContent);
  expect(chips).toEqual(["Aigakari", "aigakari-2", "角換わり"]);
});

test("出すタグが無いとき、語があれば一致しないこと、無ければまだ無いことを言う", () => {
  const { input } = renderPanel();
  fireEvent.change(input, { target: { value: "無い" } });
  expect(screen.getByText("一致するタグがありません")).toBeTruthy();

  cleanup();
  render(
    <TagFilterPanel
      contextualTags={[]}
      frequentTags={[]}
      selectedTags={[]}
      onToggleTag={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText("タグがまだありません")).toBeTruthy();
});
