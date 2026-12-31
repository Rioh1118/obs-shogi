// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Err, Ok, type AsyncResult, type Result } from "@/shared/lib/result";

const config = vi.hoisted(() => ({
  chooseRootDir: vi.fn<(opts?: { force?: boolean }) => AsyncResult<string | null, string>>(),
}));

vi.mock("@/entities/app-config", async (importActual) => {
  const actual = await importActual<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: () => config as unknown as ReturnType<typeof actual.useAppConfig>,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});

const { default: ChooseWorkspaceButton } =
  await import("@/features/choose-workspace/ui/ChooseWorkspaceButton");

beforeEach(() => {
  config.chooseRootDir.mockReset();
});

afterEach(() => {
  cleanup();
});

async function press() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "フォルダを選択…" }));
  });
}

test("押すと、今の設定があってもピッカーを開く", async () => {
  config.chooseRootDir.mockResolvedValue(Ok(null));
  render(<ChooseWorkspaceButton onChosen={vi.fn()} onFailed={vi.fn()} />);

  await press();

  expect(config.chooseRootDir).toHaveBeenCalledTimes(1);
  expect(config.chooseRootDir).toHaveBeenCalledWith({ force: true });
});

test("選んだフォルダを呼び出し側へ返す", async () => {
  config.chooseRootDir.mockResolvedValue(Ok("/ws/new"));
  const onChosen = vi.fn();
  render(<ChooseWorkspaceButton onChosen={onChosen} onFailed={vi.fn()} />);

  await press();

  expect(onChosen).toHaveBeenCalledTimes(1);
  expect(onChosen).toHaveBeenCalledWith("/ws/new");
});

test("選ばずに閉じたら呼び出し側へ返さない", async () => {
  config.chooseRootDir.mockResolvedValue(Ok(null));
  const onChosen = vi.fn();
  const onFailed = vi.fn();
  render(<ChooseWorkspaceButton onChosen={onChosen} onFailed={onFailed} />);

  await press();

  expect(onChosen).not.toHaveBeenCalled();
  expect(onFailed).not.toHaveBeenCalled();
});

test("選んだ後に失敗したら、理由を呼び出し側へ返す", async () => {
  config.chooseRootDir.mockResolvedValue(Err("書けない"));
  const onChosen = vi.fn();
  const onFailed = vi.fn();
  render(<ChooseWorkspaceButton onChosen={onChosen} onFailed={onFailed} />);

  await press();

  expect(onFailed).toHaveBeenCalledWith("書けない");
  expect(onChosen).not.toHaveBeenCalled();
});

test("ダイアログを開いている間は、もう一度押せない", async () => {
  let close!: (chosen: Result<string | null, string>) => void;
  config.chooseRootDir.mockReturnValue(new Promise((resolve) => (close = resolve)));
  render(<ChooseWorkspaceButton onChosen={vi.fn()} onFailed={vi.fn()} />);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "フォルダを選択…" });

  await press();
  expect(button.disabled).toBe(true);

  await act(async () => close(Ok(null)));
  expect(button.disabled).toBe(false);
});
