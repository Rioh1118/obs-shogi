// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TagsInput } from "../TagsInput";

afterEach(cleanup);

function renderInput(tags: string[] = []) {
  const onChange = vi.fn();
  render(<TagsInput label="タグ" id="tags" tags={tags} onChange={onChange} />);
  return { input: screen.getByRole("textbox"), onChange };
}

test("日本語の変換を確定する Enter では、タグを足さない", () => {
  const { input, onChange } = renderInput();
  fireEvent.change(input, { target: { value: "角換わり" } });

  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
  expect(onChange).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: "Enter" });
  expect(onChange).toHaveBeenCalledWith(["角換わり"]);
});

test("修飾キーを足した Backspace では、前のタグを消さない", () => {
  const { input, onChange } = renderInput(["矢倉"]);

  fireEvent.keyDown(input, { key: "Backspace", altKey: true });
  expect(onChange).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: "Backspace" });
  expect(onChange).toHaveBeenCalledWith([]);
});
