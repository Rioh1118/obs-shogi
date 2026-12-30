// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ProfileFormState } from "@/features/settings/model/useProfileForm";
import { ProfileForm } from "@/features/settings/ui/engine-files-tab/ProfileForm";

afterEach(cleanup);

function renderForm() {
  const submit = vi.fn(async () => {});
  const form: ProfileFormState = {
    draft: "研究用",
    isCreating: false,
    error: null,
    inputRef: createRef<HTMLInputElement>(),
    focusInput: vi.fn(),
    changeDraft: vi.fn(),
    submit,
  };
  render(<ProfileForm form={form} />);
  return { input: screen.getByRole("textbox", { name: "作成するフォルダの名前" }), submit };
}

test("日本語の変換を確定する Enter では、フォルダを作成しない", () => {
  const { input, submit } = renderForm();

  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
  expect(submit).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: "Enter" });
  expect(submit).toHaveBeenCalledTimes(1);
});
