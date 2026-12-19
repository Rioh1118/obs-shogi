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
