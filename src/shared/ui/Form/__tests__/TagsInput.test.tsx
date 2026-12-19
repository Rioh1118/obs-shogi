// @vitest-environment happy-dom
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TagsInput } from "@/shared/ui/Form/TagsInput";

afterEach(cleanup);

/** 親と同じく、タグと打ちかけの文字を state に持って渡す */
function StatefulTagsInput({
  initial,
  onTags,
  onDraft,
}: {
  initial: string[];
  onTags: (tags: string[]) => void;
  onDraft: (draft: string) => void;
}) {
  const [tags, setTags] = useState(initial);
  const [draft, setDraft] = useState("");
  return (
    <TagsInput
      label="タグ"
      id="tags"
      tags={tags}
      onChange={(next) => {
        onTags(next);
        setTags(next);
      }}
      draft={draft}
      onDraftChange={(next) => {
        onDraft(next);
        setDraft(next);
      }}
    />
  );
}

function renderInput(tags: string[] = []) {
  const onChange = vi.fn<(tags: string[]) => void>();
  const onDraft = vi.fn<(draft: string) => void>();
  render(<StatefulTagsInput initial={tags} onTags={onChange} onDraft={onDraft} />);
  const input = screen.getByRole<HTMLInputElement>("textbox");
  /** いま出ているタグ。外すボタンの名前から読む */
  const shown = () =>
    screen
      .queryAllByRole("button", { name: /を削除$/ })
      .map((b) => b.getAttribute("aria-label")!.replace(/を削除$/, ""));
  return { input, onChange, onDraft, shown };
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

test.each([
  ["研究,角換わり", ["研究", "角換わり"]],
  ["研究、角換わり", ["研究", "角換わり"]],
  ["研究,角換わり、終盤", ["研究", "角換わり", "終盤"]],
  [" 研究 ,, 角換わり ,", ["研究", "角換わり"]],
])("「%s」を貼り付けると、区切った全部をタグにする（AC-M29）", (pasted, expected) => {
  const { input, onChange, shown } = renderInput();

  fireEvent.change(input, { target: { value: pasted } });

  expect(onChange).toHaveBeenCalledTimes(1);
  expect(shown()).toEqual(expected);
  expect(input.value).toBe("");
});

test("貼り付けた中の、もうあるタグと同じものは足さない", () => {
  const { input, shown } = renderInput(["研究"]);

  fireEvent.change(input, { target: { value: "研究,終盤,終盤" } });

  expect(shown()).toEqual(["研究", "終盤"]);
});

test("区切った結果が上限を超えたら、入る分だけを前から足す", () => {
  const nine = Array.from({ length: 9 }, (_, i) => `t${i}`);
  const { input, shown } = renderInput(nine);

  fireEvent.change(input, { target: { value: "a,b,c" } });

  expect(shown()).toEqual([...nine, "a"]);
  expect(input.readOnly).toBe(true);
  expect(input.placeholder).toBe("最大タグ数に達しました");
});

test("10個のときは打てず、1つ外すと打てる（AC-M33）", () => {
  const ten = Array.from({ length: 10 }, (_, i) => `t${i}`);
  const { input } = renderInput(ten);
  expect(input.readOnly).toBe(true);
  expect(input.placeholder).toBe("最大タグ数に達しました");

  fireEvent.click(screen.getByRole("button", { name: "t3を削除" }));

  expect(input.readOnly).toBe(false);
  expect(input.placeholder).toBe("戦法や戦型を入力…");
});

test("上限に達しても、焦点はタグの欄に残る", () => {
  const nine = Array.from({ length: 9 }, (_, i) => `t${i}`);
  const { input } = renderInput(nine);
  input.focus();

  fireEvent.change(input, { target: { value: "終盤" } });
  fireEvent.keyDown(input, { key: "Enter" });

  expect(input.readOnly).toBe(true);
  expect(input.disabled).toBe(false);
  expect(document.activeElement).toBe(input);
});

test("上限のときも、Backspace で最後のタグを外せる", () => {
  const ten = Array.from({ length: 10 }, (_, i) => `t${i}`);
  const { input, shown } = renderInput(ten);
  // 無効の欄には焦点が入らず、実際には Backspace を押せない。テストの環境は無効の欄にもキーを届けるので、先に見る
  expect(input.disabled).toBe(false);

  fireEvent.keyDown(input, { key: "Backspace" });

  expect(shown()).toEqual(ten.slice(0, 9));
});

test("日本語の変換中は区切りで割らず、確定したときに割る", () => {
  const { input, onChange, onDraft } = renderInput();

  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: "けんきゅう、" } });
  expect(onChange).not.toHaveBeenCalled();
  expect(onDraft).toHaveBeenLastCalledWith("けんきゅう、");

  fireEvent.compositionEnd(input, { target: { value: "研究、" } });
  expect(onChange).toHaveBeenCalledWith(["研究"]);
  expect(input.value).toBe("");
});

test("打った文字は、打つたびに親へ渡す", () => {
  const { input, onDraft } = renderInput();

  fireEvent.change(input, { target: { value: "終" } });
  fireEvent.change(input, { target: { value: "終盤" } });

  expect(onDraft.mock.calls).toEqual([["終"], ["終盤"]]);
});

test("Esc は打ちかけの文字を消す", () => {
  const { input, onDraft } = renderInput();
  fireEvent.change(input, { target: { value: "終盤" } });

  fireEvent.keyDown(input, { key: "Escape" });

  expect(onDraft).toHaveBeenLastCalledWith("");
  expect(input.value).toBe("");
});
