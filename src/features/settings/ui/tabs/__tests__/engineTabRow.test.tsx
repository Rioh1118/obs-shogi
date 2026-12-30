// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

import { memo } from "react";
import type { EnginePreset, PresetId } from "@/entities/engine-presets";
import type { EngineFolder } from "@/features/settings/model/useEngineFolder";

const presets = { current: [] as EnginePreset[] };

vi.mock("@/features/settings/model/useEngineFolder", () => {
  const folder = { configLoaded: true, hasRoot: true, next: null, warnings: [], run: () => {} };
  const mocked = { useEngineFolder: () => folder as unknown as EngineFolder };
  return mocked satisfies typeof import("@/features/settings/model/useEngineFolder");
});

vi.mock("@/features/settings/ui/engine-files-tab/EngineFolderSection", () => {
  const mocked = { EngineFolderSection: () => <></> };
  return mocked satisfies typeof import("@/features/settings/ui/engine-files-tab/EngineFolderSection");
});

vi.mock("@/features/settings/ui/engine-tab/MateSearchSection", () => {
  const mocked = { default: memo(() => <></>) };
  return mocked satisfies typeof import("@/features/settings/ui/engine-tab/MateSearchSection");
});

vi.mock(
  "@/entities/engine-presets/model/useEnginePresets",
  () =>
    ({
      useEnginePresets: () =>
        ({
          state: { presets: presets.current, selectedPresetId: null, writable: true },
        }) as unknown as ReturnType<
          typeof import("@/entities/engine-presets/model/useEnginePresets").useEnginePresets
        >,
    }) satisfies typeof import("@/entities/engine-presets/model/useEnginePresets"),
);

const { default: EngineTab } = await import("@/features/settings/ui/tabs/EngineTab");

const PRESET: EnginePreset = {
  id: "p1" as PresetId,
  label: "やねうら王",
  profileName: "hao",
  enginePath: "/ai/engines/YaneuraOu",
  evalFilePath: "/ai/hao/eval/nn.bin",
  bookEnabled: false,
  bookFilePath: null,
  options: {},
};

afterEach(cleanup);

const files = (container: HTMLElement) =>
  [...container.querySelectorAll(".presetRow")].map((row) => [
    row.querySelector(".presetRow__file--engine")?.textContent,
    row.querySelector(".presetRow__file:not(.presetRow__file--engine)")?.textContent,
  ]);

describe("エンジンの行", () => {
  test("エンジンと評価関数を出す。評価関数はフォルダとファイルで", () => {
    presets.current = [PRESET];
    const { container, queryByText } = render(<EngineTab />);

    expect(files(container)).toEqual([["YaneuraOu", "hao / nn.bin"]]);
    expect(queryByText("要設定")).toBeNull();
    expect(queryByText("設定済み")).toBeNull();
  });

  test("全体のパスは題で読める", () => {
    presets.current = [PRESET];
    const { container } = render(<EngineTab />);

    expect(container.querySelector<HTMLElement>(".presetRow__file--engine")?.title).toBe(
      "/ai/engines/YaneuraOu",
    );
    expect(
      container.querySelector<HTMLElement>(".presetRow__file:not(.presetRow__file--engine)")?.title,
    ).toBe("/ai/hao/eval/nn.bin");
  });

  test("評価関数（と、そのフォルダの名前）が無くても何も言わない。エンジンが無ければ要設定", () => {
    presets.current = [
      { ...PRESET, profileName: "", evalFilePath: "" },
      { ...PRESET, id: "p2" as PresetId, label: "空", enginePath: "" },
    ];
    const { container, getAllByText } = render(<EngineTab />);

    expect(files(container)).toEqual([
      ["YaneuraOu", "なし"],
      ["未設定", "hao / nn.bin"],
    ]);
    expect(getAllByText("要設定")).toHaveLength(1);
  });
});
