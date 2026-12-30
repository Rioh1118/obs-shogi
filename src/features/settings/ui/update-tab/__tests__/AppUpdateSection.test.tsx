// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { ManualCheckResult, UpdaterStatus } from "@/entities/updater";

const world = vi.hoisted(() => ({
  updater: {
    status: { phase: "idle" } as unknown,
    persisted: null as { skippedVersion: string | null; lastCheckedMs: number | null } | null,
    manualCheck: null as unknown,
    isChecking: false,
    checkNow: vi.fn(async () => {}),
    unskip: vi.fn(async () => {}),
  },
  getAppVersion: vi.fn<() => Promise<string>>(),
}));

vi.mock("@/entities/updater", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/updater")>();
  return {
    ...actual,
    useUpdater: () => world.updater as unknown as ReturnType<typeof actual.useUpdater>,
  } satisfies typeof import("@/entities/updater");
});

vi.mock(
  "@/shared/api/app/appVersion",
  () =>
    ({
      getAppVersion: world.getAppVersion,
    }) satisfies typeof import("@/shared/api/app/appVersion"),
);

const { default: AppUpdateSection } =
  await import("@/features/settings/ui/update-tab/AppUpdateSection");

async function renderTab() {
  const view = render(<AppUpdateSection />);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  world.updater.status = { phase: "idle" } satisfies UpdaterStatus;
  world.updater.persisted = { skippedVersion: null, lastCheckedMs: null };
  world.updater.manualCheck = null;
  world.updater.isChecking = false;
  world.updater.checkNow.mockClear();
  world.updater.unskip.mockClear();
  world.getAppVersion.mockReset().mockResolvedValue("1.2.3");
});

afterEach(cleanup);

describe("「アプリの更新」のタブ", () => {
  const check = () => screen.getByRole<HTMLButtonElement>("button", { name: "更新を確認" });

  test("版が取れれば出す", async () => {
    await renderTab();

    expect(screen.getByRole("heading", { name: "ObsShogi 1.2.3" })).toBeTruthy();
  });

  test("バージョンを取得できない場合は、名前だけを表示する", async () => {
    world.getAppVersion.mockRejectedValue(new Error("no"));
    await renderTab();

    expect(screen.getByRole("heading", { name: "ObsShogi" })).toBeTruthy();
  });

  test("一度も確認できていなければそう書く", async () => {
    await renderTab();

    expect(screen.getByText("最後に確認できた時刻: まだ確認できていません")).toBeTruthy();
  });

  test("記憶をまだ読めていなくても同じ", async () => {
    world.updater.persisted = null;
    await renderTab();

    expect(screen.getByText("最後に確認できた時刻: まだ確認できていません")).toBeTruthy();
  });

  test("確認できた時刻を日本語の形で出す", async () => {
    const ms = new Date(2026, 10, 1, 9, 5).getTime();
    world.updater.persisted = { skippedVersion: null, lastCheckedMs: ms };
    await renderTab();

    expect(screen.getByText("最後に確認できた時刻: 2026/11/01 09:05")).toBeTruthy();
  });

  test("押すと確認する。確認中は押せない", async () => {
    const { rerender } = await renderTab();

    fireEvent.click(check());
    expect(world.updater.checkNow).toHaveBeenCalledTimes(1);

    world.updater.isChecking = true;
    rerender(<AppUpdateSection />);
    expect(check().disabled).toBe(true);
  });

  test.each<UpdaterStatus>([
    { phase: "downloading", progress: 10 },
    { phase: "installing" },
    { phase: "ready" },
  ])("取得を始めてからは押せない: %o", async (status) => {
    world.updater.status = status;
    await renderTab();

    expect(check().disabled).toBe(true);
  });

  test.each<UpdaterStatus>([
    { phase: "available", version: "2.0.0" },
    { phase: "error", failure: { stage: "download", detail: "x" } },
  ])("カードが出ていても押せる: %o", async (status) => {
    world.updater.status = status;
    await renderTab();

    expect(check().disabled).toBe(false);
  });

  test("押していなければ結果を出さない", async () => {
    await renderTab();

    expect(screen.queryByRole("status")).toBeNull();
  });

  test.each<[ManualCheckResult, string]>([
    [{ kind: "upToDate" }, "最新版を使っています。"],
    [
      { kind: "found", version: "2.0.0" },
      "新しいバージョン v2.0.0 が公開されています。更新の通知から更新できます。",
    ],
    [
      { kind: "foundButSkipped", version: "2.0.0" },
      "新しいバージョン v2.0.0 がありますが、この版は飛ばす設定になっています。",
    ],
    [{ kind: "failed" }, "更新を確認できませんでした。通信を確認して、もう一度お試しください。"],
  ])("確認の結果を出す: %o", async (result, text) => {
    world.updater.manualCheck = result;
    await renderTab();

    expect(screen.getByRole("status").textContent).toBe(text);
  });

  test("飛ばしている版を出し、解除できる", async () => {
    world.updater.persisted = { skippedVersion: "2.0.0", lastCheckedMs: null };
    await renderTab();

    expect(screen.getByText("v2.0.0 を飛ばす設定になっています")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "解除" }));

    expect(world.updater.unskip).toHaveBeenCalledTimes(1);
  });

  test("飛ばしていなければ解除を出さない", async () => {
    await renderTab();

    expect(screen.queryByRole("button", { name: "解除" })).toBeNull();
  });
});
