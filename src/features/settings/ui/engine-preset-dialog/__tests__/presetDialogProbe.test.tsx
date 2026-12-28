// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { EngineFilesIndex } from "@/shared/api/wire.gen";
import type { ProbeOutcome } from "@/entities/engine";
import type { EnginePreset, PresetId } from "@/entities/engine-presets";

const ENGINE_ROOT = "/Users/me/ai";
const ENGINE_A = `${ENGINE_ROOT}/engines/a`;
const ENGINE_B = `${ENGINE_ROOT}/engines/b`;

const PRESET: EnginePreset = {
  id: "p1" as PresetId,
  label: "テスト",
  profileName: "",
  enginePath: "",
  evalFilePath: "",
  bookEnabled: false,
  bookFilePath: null,
  options: {},
};

const INDEX: EngineFilesIndex = {
  engine_root: ENGINE_ROOT,
  engines_dir: { path: `${ENGINE_ROOT}/engines`, exists: true, kind: "dir" },
  engines: [
    { entry: "a", path: ENGINE_A, kind: "file", launchability: "ready" },
    { entry: "b", path: ENGINE_B, kind: "file", launchability: "ready" },
  ],
  profiles: [
    {
      name: "hao",
      path: `${ENGINE_ROOT}/hao`,
      has_eval_dir: true,
      has_book_dir: false,
      eval_files: [{ entry: "nn.bin", path: `${ENGINE_ROOT}/hao/eval/nn.bin`, kind: "file" }],
      eval_options: [],
      eval_options_outside_eval: false,
      book_files: [],
    },
    {
      name: "li",
      path: `${ENGINE_ROOT}/li`,
      has_eval_dir: true,
      has_book_dir: true,
      eval_files: [{ entry: "nn.bin", path: `${ENGINE_ROOT}/li/eval/nn.bin`, kind: "file" }],
      eval_options: [],
      eval_options_outside_eval: false,
      book_files: [
        {
          entry: "user_book1.db",
          path: `${ENGINE_ROOT}/li/book/user_book1.db`,
          kind: "file",
        },
      ],
    },
  ],
};

type Pending = {
  args: { enginePath: string; token: number };
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
};
const probes: Pending[] = [];
const presets = { current: PRESET };
const updatePreset = vi.fn<(id: PresetId, patch: Partial<EnginePreset>) => Promise<boolean>>();

vi.mock(
  "@tauri-apps/api/core",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@tauri-apps/api/core")>()),
      invoke: (<T,>(cmd: string, args?: unknown) => {
        if (cmd !== "probe_engine") throw new Error(`unexpected ${cmd}`);
        return new Promise<T>((resolve, reject) =>
          probes.push({
            args: args as Pending["args"],
            resolve: resolve as Pending["resolve"],
            reject,
          }),
        );
      }) as typeof import("@tauri-apps/api/core").invoke,
    }) satisfies typeof import("@tauri-apps/api/core"),
);

const dialogOpen = vi.fn<() => Promise<string | null>>();
vi.mock(
  "@tauri-apps/plugin-dialog",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@tauri-apps/plugin-dialog")>()),
      open: (() => dialogOpen()) as unknown as typeof import("@tauri-apps/plugin-dialog").open,
    }) satisfies typeof import("@tauri-apps/plugin-dialog"),
);

vi.mock(
  "@/entities/app-config",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/entities/app-config")>()),
      useAppConfig: () =>
        ({ config: { engine_root: ENGINE_ROOT } }) as unknown as ReturnType<
          typeof import("@/entities/app-config").useAppConfig
        >,
    }) satisfies typeof import("@/entities/app-config"),
);

vi.mock(
  "@/entities/engine-presets/model/useEnginePresets",
  () =>
    ({
      useEnginePresets: () =>
        ({
          state: { presets: [presets.current] },
          updatePreset,
        }) as unknown as ReturnType<
          typeof import("@/entities/engine-presets/model/useEnginePresets").useEnginePresets
        >,
    }) satisfies typeof import("@/entities/engine-presets/model/useEnginePresets"),
);

vi.mock(
  "@/entities/engine-files/api/engineFiles",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/entities/engine-files/api/engineFiles")>()),
      scanEngineRoot: () => Promise.resolve(INDEX),
      ensureEnginesDir: () => Promise.resolve(""),
    }) satisfies typeof import("@/entities/engine-files/api/engineFiles"),
);

const notify = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({
      notify,
      dismiss: vi.fn(),
      dismissByKey: vi.fn(),
    })) as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { default: EnginePresetEditDialogPanel } =
  await import("@/features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel");

const DEFS: ProbeOutcome["definitions"] = [
  {
    name: "Threads",
    type: "spin",
    default: 4,
    min: 1,
    max: 512,
    label: "スレッド数",
  },
  {
    name: "USI_Hash",
    type: "spin",
    default: 1024,
    min: 1,
    max: 65536,
    label: "ハッシュ（MB）",
  },
  {
    name: "MultiPV",
    type: "spin",
    default: 1,
    min: 1,
    max: 500,
    label: "候補手の数",
  },
  {
    name: "USI_Ponder",
    type: "check",
    default: false,
    label: "相手の手番でも考える",
  },
  { name: "Style", type: "combo", default: "a", vars: ["a", "b"] },
  { name: "Model", type: "filename", default: "nn.bin" },
  {
    name: "BookMoves",
    type: "spin",
    default: 16,
    min: 0,
    max: 10000,
    label: "定跡を使う手数",
    group: "book",
  },
  { name: "Clear_Hash", type: "button" },
];

function outcome(p: Pending, name: string, defs = DEFS): ProbeOutcome {
  return {
    token: p.args.token,
    enginePath: p.args.enginePath,
    name,
    author: "someone",
    definitions: defs,
    reserved: ["USI_Ponder"],
  };
}

const engineSelect = () =>
  screen.getByLabelText("エンジン", {
    selector: "select",
  }) as HTMLSelectElement;
const saveButton = () => screen.getByRole("button", { name: "保存" }) as HTMLButtonElement;
const tick = () => new Promise((r) => setTimeout(r, 0));

async function open(): Promise<ReturnType<typeof render>> {
  const view = render(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);
  await waitFor(() => expect(engineSelect().disabled).toBe(false), {
    timeout: 5000,
  });
  return view;
}

async function saved(): Promise<Partial<EnginePreset>> {
  fireEvent.click(saveButton());
  await waitFor(() => expect(updatePreset).toHaveBeenCalled());
  return updatePreset.mock.calls[0][1];
}

beforeEach(() => {
  probes.length = 0;
  presets.current = PRESET;
  updatePreset.mockReset().mockResolvedValue(true);
  dialogOpen.mockReset();
});

afterEach(cleanup);

describe("読み込み", () => {
  test("エンジンを選ぶと読み込み、うまくいけば何も言わない。名乗りで出し、保存に定義が載る（画面の名前は除く）", async () => {
    await open();
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    expect(probes.map((p) => p.args.enginePath)).toEqual([ENGINE_A]);
    expect(screen.getByText("エンジンを読み込み中…")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);

    probes[0].resolve(outcome(probes[0], "Engine A"));
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(screen.queryByText(/読み込み中|取得|未取得/)).toBeNull();
    expect(engineSelect().selectedOptions[0].textContent).toBe("Engine A");

    const patch = await saved();
    expect(patch.definitionsFor).toBe(ENGINE_A);
    expect(patch.definitions?.[0]).not.toHaveProperty("label");
  }, 20000);

  test("エンジンを持つプリセットを開くと、すぐ読み込む", async () => {
    presets.current = { ...PRESET, enginePath: ENGINE_A };
    await open();
    expect(probes.map((p) => p.args.enginePath)).toEqual([ENGINE_A]);
  }, 20000);

  test("選び直したエンジンを読み込めなかったら、前のエンジンの名乗りで出さず、名乗りを保存しない", async () => {
    presets.current = { ...PRESET, enginePath: ENGINE_A };
    await open();
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await waitFor(() => expect(engineSelect().selectedOptions[0].textContent).toBe("Engine A"));

    fireEvent.change(engineSelect(), { target: { value: ENGINE_B } });
    probes[1].reject({ kind: "notUsi", message: "no usiok" });
    await screen.findByRole("alert");
    expect(engineSelect().value).toBe(ENGINE_B);
    expect([...engineSelect().options].map((o) => o.textContent)).not.toContain("Engine A");
    expect((await saved()).engineName).toBeNull();
  }, 20000);

  test("いまのエンジンを読み込めていなければ、保存してある名乗りで出さない", async () => {
    presets.current = { ...PRESET, enginePath: ENGINE_A, engineName: "Old Build" };
    await open();
    probes[0].reject({ kind: "notUsi", message: "no usiok" });
    await screen.findByRole("alert");
    expect([...engineSelect().options].map((o) => o.textContent)).not.toContain("Old Build");
  }, 20000);

  test("選び直した後に前の読み込みが返っても、選び直したエンジンを使う（A→B→A も）", async () => {
    await open();
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    fireEvent.change(engineSelect(), { target: { value: ENGINE_B } });
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    const [first, , third] = probes;

    first.resolve(outcome(first, "Engine A (old)"));
    await tick();
    expect(saveButton().disabled).toBe(true);

    third.resolve(outcome(third, "Engine A"));
    await waitFor(() => expect(engineSelect().selectedOptions[0].textContent).toBe("Engine A"));
    expect(saveButton().disabled).toBe(false);
  }, 20000);

  test("読めなかったら理由と「もう一度読み込む」を出し、押すと読み込み直す", async () => {
    await open();
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    probes[0].reject({ kind: "notUsi", message: "no usiok" });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("USI エンジンとして応答しませんでした");
    expect(alert.textContent).toContain("詳細: no usiok");

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
    expect(probes.map((p) => p.args.enginePath)).toEqual([ENGINE_A, ENGINE_A]);
  }, 20000);

  test("「中止」で保存でき、後から返った結果は使わない", async () => {
    await open();
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    fireEvent.click(screen.getByRole("button", { name: "中止" }));
    expect(saveButton().disabled).toBe(false);

    probes[0].resolve(outcome(probes[0], "Engine A"));
    await tick();
    expect(engineSelect().selectedOptions[0].textContent).not.toBe("Engine A");

    expect(screen.getByText(/エンジンをまだ読み込んでいません/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
    expect(probes.map((p) => p.args.enginePath)).toEqual([ENGINE_A, ENGINE_A]);
  }, 20000);

  test("読み込み中にプリセットが読み直されても、保存は塞がったまま", async () => {
    const view = await open();
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    presets.current = { ...PRESET };
    view.rerender(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);
    await tick();
    expect(saveButton().disabled).toBe(true);
  }, 20000);
});

describe("値を定義に当てる", () => {
  test("読み込んだら値を当て、変えた値を1行にまとめて見せる。待つ間の編集は残る", async () => {
    presets.current = {
      ...PRESET,
      options: { NetworkDelay: "120", Threads: "999" },
    };
    await open();
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    probes[0].resolve(outcome(probes[0], "Engine A"));

    const summary = await screen.findByText(/このエンジンに合わせて 2 件の値を変えました/);
    fireEvent.click(summary);
    expect(
      screen.getByText("NetworkDelay = 120 を削除しました（このエンジンに無い）"),
    ).toBeTruthy();

    expect((await saved()).options).toEqual({ Threads: "512", MultiPV: "3" });
  }, 20000);

  test("A で外した値は、それを受ける B に選び直すと戻る", async () => {
    presets.current = { ...PRESET, options: { NetworkDelay: "120" } };
    await open();
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await screen.findByText(/このエンジンに合わせて/);

    fireEvent.change(engineSelect(), { target: { value: ENGINE_B } });
    probes[1].resolve(
      outcome(probes[1], "Engine B", [
        { name: "NetworkDelay", type: "spin", default: 0, min: 0, max: 10000 },
      ]),
    );
    await waitFor(() => expect(engineSelect().selectedOptions[0].textContent).toBe("Engine B"));
    expect((await saved()).options).toEqual({ NetworkDelay: "120" });
  }, 20000);
});

describe("使うもの", () => {
  test("評価関数は「フォルダ / ファイル」で選び、選んだフォルダの名前を保持する。定跡は「使わない」を選べる", async () => {
    presets.current = {
      ...PRESET,
      bookEnabled: true,
      bookFilePath: `${ENGINE_ROOT}/li/book/user_book1.db`,
    };
    await open();

    const evalSelect = screen.getByLabelText("評価関数", {
      selector: "select",
    });
    fireEvent.change(evalSelect, {
      target: { value: `${ENGINE_ROOT}/li/eval/nn.bin` },
    });
    fireEvent.change(screen.getByLabelText("定跡", { selector: "select" }), {
      target: { value: "" },
    });
    fireEvent.change(engineSelect(), { target: { value: ENGINE_A } });
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await waitFor(() => expect(saveButton().disabled).toBe(false));

    const patch = await saved();
    expect(patch.evalFilePath).toBe(`${ENGINE_ROOT}/li/eval/nn.bin`);
    expect(patch.profileName).toBe("li");
    expect([patch.bookEnabled, patch.bookFilePath]).toEqual([false, null]);
  }, 20000);

  test("評価関数の「指定しない」は埋め直されず、そのフォルダの名前も外れる", async () => {
    presets.current = {
      ...PRESET,
      enginePath: ENGINE_A,
      profileName: "hao",
      evalFilePath: `${ENGINE_ROOT}/hao/eval/nn.bin`,
    };
    await open();
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await waitFor(() => expect(saveButton().disabled).toBe(false));

    const evalSelect = screen.getByLabelText("評価関数", {
      selector: "select",
    }) as HTMLSelectElement;
    fireEvent.change(evalSelect, { target: { value: "" } });
    await tick();
    expect(evalSelect.value).toBe("");

    const patch = await saved();
    expect([patch.evalFilePath, patch.profileName]).toEqual(["", ""]);
  }, 20000);

  test("空欄の補完は作ったばかりのプリセットにだけ。エンジンのあるプリセットの評価関数の空は埋めない", async () => {
    await open();
    const evalSelect = () =>
      screen.getByLabelText("評価関数", {
        selector: "select",
      }) as HTMLSelectElement;
    await waitFor(() => expect(evalSelect().value).toBe(`${ENGINE_ROOT}/hao/eval/nn.bin`));
    fireEvent.change(evalSelect(), { target: { value: "" } });
    await tick();
    expect(evalSelect().value).toBe("");
    cleanup();

    presets.current = { ...PRESET, enginePath: ENGINE_A };
    await open();
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(evalSelect().value).toBe("");
  }, 20000);

  test("使わない定跡のパスは、保存で落とす", async () => {
    presets.current = {
      ...PRESET,
      enginePath: ENGINE_A,
      bookEnabled: false,
      bookFilePath: `${ENGINE_ROOT}/li/book/user_book1.db`,
    };
    await open();
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(
      (
        screen.getByLabelText("定跡", {
          selector: "select",
        }) as HTMLSelectElement
      ).value,
    ).toBe("");

    const patch = await saved();
    expect([patch.bookEnabled, patch.bookFilePath]).toEqual([false, null]);
  }, 20000);
});

describe("解析", () => {
  test("候補手の数は、押したボタンをもう一度押すと初期値（値を持たない）に戻る", async () => {
    presets.current = {
      ...PRESET,
      enginePath: ENGINE_A,
      options: { MultiPV: "5" },
    };
    await open();
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await waitFor(() => expect(saveButton().disabled).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "5" }));
    expect((await saved()).options).toEqual({});
  }, 20000);

  test("ボタンに無い値になったら、数の欄を開いて値を出す。空にしたら初期値", async () => {
    presets.current = {
      ...PRESET,
      enginePath: ENGINE_A,
      options: { MultiPV: "5" },
    };
    await open();
    probes[0].resolve(
      outcome(probes[0], "Engine A", [
        { name: "MultiPV", type: "spin", default: 1, min: 1, max: 4 },
      ]),
    );
    const input = (await screen.findByLabelText("候補手の数（数値で入力）")) as HTMLInputElement;
    expect(input.value).toBe("4");
    expect((screen.getByRole("button", { name: "ほかの数…" }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    fireEvent.change(input, { target: { value: "" } });
    expect((await saved()).options).toEqual({});
  }, 20000);
});

describe("エンジンの設定", () => {
  async function loaded(options: Record<string, string> = {}, extra: Partial<EnginePreset> = {}) {
    presets.current = { ...PRESET, enginePath: ENGINE_A, options, ...extra };
    await open();
    probes[0].resolve(outcome(probes[0], "Engine A"));
    await screen.findByLabelText("エンジン設定を検索");
  }

  test("日本語の名前で並べ、綴りを添える。辞書に無い名前は綴りのまま。アプリが決める項目と button は出さない", async () => {
    await loaded();
    expect(screen.getByText("スレッド数")).toBeTruthy();
    expect(screen.getByText("Threads")).toBeTruthy();
    expect(screen.getByText("Style")).toBeTruthy();
    expect(screen.queryByText("相手の手番でも考える")).toBeNull();
    expect(screen.queryByText("Clear_Hash")).toBeNull();
  }, 20000);

  test("定跡を使わないときは定跡の設定を出さない", async () => {
    await loaded();
    expect(screen.queryByText("定跡を使う手数")).toBeNull();
  }, 20000);

  test("型ごとの欄で値を変え、保存に載る（数は欄を離れたときに範囲へ丸める）", async () => {
    await loaded();
    fireEvent.change(screen.getByDisplayValue("初期値（a）"), {
      target: { value: "b" },
    });
    const threads = screen.getByPlaceholderText(/初期値（4）/);
    fireEvent.change(threads, { target: { value: "999" } });
    fireEvent.blur(threads);
    fireEvent.change(screen.getByPlaceholderText("初期値（nn.bin）"), {
      target: { value: "/e/model.bin" },
    });
    expect((await saved()).options).toEqual({
      Style: "b",
      Threads: "512",
      Model: "/e/model.bin",
    });
  }, 20000);

  test("日本語で探せる。絞り込み中は表示中の行だけを初期値に戻す", async () => {
    await loaded({ Style: "b", Threads: "8", MultiPV: "5" });
    fireEvent.change(screen.getByLabelText("エンジン設定を検索"), {
      target: { value: "スレッド" },
    });
    expect(screen.queryByText("Style")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "表示中の 1 件を初期値に戻す" }));
    expect((await saved()).options).toEqual({ Style: "b", MultiPV: "5" });
  }, 20000);

  test("ファイルを選ぶ画面を開けなければ、理由と代わりの手を出す", async () => {
    dialogOpen.mockRejectedValueOnce(new Error("dialog.open not allowed"));
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "選択…" }));
    const message = await screen.findByText(/ファイルを選択する画面を開けませんでした/);
    expect(message.textContent).toContain("欄にパスを直接入力してください");
  }, 20000);
});
