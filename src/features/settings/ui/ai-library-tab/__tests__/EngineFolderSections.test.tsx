// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { AiRootIndex, FsKind } from "@/entities/ai-library/api/aiLibrary";
import type { NotifyRequest } from "@/shared/lib/notification/types";

type OpenOfficialSite = typeof import("@/shared/api/shell/officialSite").openOfficialSite;

/**
 * 「開く」が、**開けない場所を開かせない**こと。
 *
 * この経路の失敗は「そこに無い」か「ファイル管理ソフトを呼べない」のどちらかで、
 * どちらも押した人には同じに見える。押せる条件と本文の両方が揃っていないと、
 * 無いフォルダを Finder で探させる案内になる。
 */

const AI_ROOT = "/Users/me/ai";

const revealInFileManager =
  vi.fn<(path: string) => Promise<{ success: boolean; error?: string }>>();
const notify = vi.fn<(request: NotifyRequest) => void>();
const scanAiRoot = vi.fn<(root: string) => Promise<AiRootIndex>>();
/** 本番と同じ形（`AsyncResult<string | null, string>`）。取り消しは `data: null` */
type PickResult = { success: true; data: string | null } | { success: false; error: string };
const chooseAiRoot = vi.fn<() => Promise<PickResult>>();
const ensureEnginesDir = vi.fn<(root: string) => Promise<string>>();
/** 本番と同じ形（`AsyncResult<string, FsError>`）。名前の失敗を作れる必要がある */
type CreateResult = { success: true; data: string } | { success: false; error: { code: string } };
const createAiProfileDirs = vi.fn<(root: string, name: string) => Promise<CreateResult>>();

/** `config` は起動時に非同期で届く。届く前に mount する回を作れるようにする */
const aiRootValue = { current: AI_ROOT };

/**
 * 選択が成功したときの本番の振る舞い。**`config` も一緒に変わる**——
 * `chooseAiRoot` は保存して読み直してから返るので、返った時点で `config.ai_root` は新しい
 */
function pickReturns(root: string) {
  chooseAiRoot.mockImplementation(async () => {
    aiRootValue.current = root;
    return { success: true, data: root } as const;
  });
}

// 差し替えるのは実体の側。barrel を差し替えると再 export の全部が消える
vi.mock("@/entities/app-config/model/useAppConfig", () => ({
  useAppConfig: () => ({ config: { ai_root: aiRootValue.current }, chooseAiRoot }),
}));

vi.mock("@/entities/ai-library/api/aiLibrary", () => ({
  scanAiRoot: (root: string) => scanAiRoot(root),
  ensureEnginesDir: (root: string) => ensureEnginesDir(root),
  createAiProfileDirs: (root: string, name: string) => createAiProfileDirs(root, name),
}));

vi.mock("@/shared/api/shell/revealInFileManager", () => ({
  revealInFileManager: (path: string) => revealInFileManager(path),
}));

const openOfficialSite = vi.fn<OpenOfficialSite>();
vi.mock("@/shared/api/shell/officialSite", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/shell/officialSite")>();
  return {
    ...actual,
    openOfficialSite,
  } satisfies typeof import("@/shared/api/shell/officialSite");
});

vi.mock("@/shared/lib/notification/useNotifications", () => ({
  useNotify: () => ({ notify, dismiss: vi.fn(), dismissByKey: vi.fn() }),
}));

const { default: EngineFolderSections } =
  await import("@/features/settings/ui/ai-library-tab/EngineFolderSections");

/** `engines/` が在るか無いか（と、何として在るか）だけを変えた索引 */
function index(enginesDirExists: boolean, kind: FsKind = "dir"): AiRootIndex {
  return {
    ai_root: AI_ROOT,
    engines_dir: {
      path: `${AI_ROOT}/engines`,
      exists: enginesDirExists,
      kind: enginesDirExists ? kind : "unknown",
    },
    engines: [],
    profiles: [],
  };
}

/** エンジンが1つ在る索引。エンジンが0件だと「評価関数と定跡のフォルダを作成」の節は描かれない */
function indexWithEngine(root = AI_ROOT): AiRootIndex {
  return {
    ...index(true),
    ai_root: root,
    engines: [
      {
        entry: "YaneuraOu",
        path: `${root}/engines/YaneuraOu`,
        kind: "file",
        launchability: "ready",
      },
    ],
  };
}

/**
 * 「もう一度読み込む」。**どれでも同じ**——見つかったものの行も「次にやること」も同じ読み直しを呼ぶ。
 * 同時には出ない（片方が出ている間、もう片方は出さない）ので、在るほうを採る
 */
function scanButton() {
  return screen.getAllByRole("button", { name: /もう一度読み込む$/ })[0];
}

/**
 * スキャンが終わるまで待ち、**場所の行の**「engines/ を開く」を返す。
 *
 * 同じ名前のボタンは「次にやること」（エンジンが0件のとき）にも出るので、名前だけでは引けない。
 * 題（`title`）を持つのは場所の行のほうだけ
 */
async function renderScanned(enginesDirExists: boolean, kind: FsKind = "dir") {
  scanAiRoot.mockResolvedValue(index(enginesDirExists, kind));
  render(<EngineFolderSections />);
  // 結果が画面に入るまで待つ。待たずに押すと、まだ `loading` で塞がっているボタンを押して何も起きない回が混じる
  await scanSettled();

  return screen.getByTitle("engines/ を開く") as HTMLButtonElement;
}

beforeEach(() => {
  revealInFileManager.mockReset().mockResolvedValue({ success: true });
  openOfficialSite.mockReset().mockResolvedValue({ success: true, data: undefined });
  notify.mockReset();
  scanAiRoot.mockReset();
  chooseAiRoot.mockReset();
  ensureEnginesDir.mockReset().mockResolvedValue("");
  createAiProfileDirs.mockReset().mockResolvedValue({ success: true, data: "" });
  aiRootValue.current = AI_ROOT;
});

afterEach(cleanup);

describe("エンジンのフォルダの「開く」", () => {
  /**
   * 設定は起動時に非同期で届くので、この画面が `config === null` で mount する回がある。
   * 初回だけの読み込みにすると、後から届いたルートを誰もスキャンしない
   */
  test("ルートが後から届いても読み直す", async () => {
    aiRootValue.current = "";
    const { rerender } = render(<EngineFolderSections />);
    expect(scanAiRoot).not.toHaveBeenCalled();

    aiRootValue.current = AI_ROOT;
    scanAiRoot.mockResolvedValue(index(true));
    rerender(<EngineFolderSections />);

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith(AI_ROOT));

    // 出したかどうかだけでなく、**画面に載ったか**まで見る
    await waitFor(() => expect(screen.queryByText("未設定")).toBeNull());
    expect((screen.getByTitle("engines/ を開く") as HTMLButtonElement).disabled).toBe(false);
  });

  // 開けなかったときの読み直しも `await` を跨ぐ。その間に選び直されたら書かない
  test("開けなかった後に選び直したら、前のルートで読み直さない", async () => {
    await renderScanned(true);

    let failReveal!: (v: { success: false; error: string }) => void;
    revealInFileManager.mockReturnValue(new Promise((r) => (failReveal = r)));
    fireEvent.click(screen.getByTitle("engines/ を開く"));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue({ ...index(true), ai_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      failReveal({ success: false, error: "os error 2" });
    });

    // 読み直しはいま指しているルートで走る。前のルートでは走らせない。
    // **初回のぶんを除いた列そのものを見る**——「ちょうど N 回ではない」は
    // 0 回でも通るので、判定を壊す変異を1つも殺せない
    expect(scanAiRoot.mock.calls.map(([root]) => root).slice(1)).toEqual([
      "/Users/me/ai2",
      "/Users/me/ai2",
    ]);
  });

  /**
   * スキャン中に「まだ何も読めていない」と同じ画面へ落ちないこと。
   *
   * 進行中に索引を捨てると、開くボタンが押せなくなり、手順書の段階が塞がり、
   * 押したスキャンのボタン自身も消える。`unknown` なので作成も出ない——
   * engines に対してできることが1つも無くなる。
   * 残るのは常設の「選択…」だけで、それはルートを選び直す操作であって、
   * いま在るフォルダへ戻る道ではない
   */
  test("再スキャン中も、読めていた engines/ は開ける", async () => {
    const button = await renderScanned(true);
    scanAiRoot.mockReturnValue(new Promise(() => {}));

    fireEvent.click(scanButton());

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledTimes(2));
    expect(button.disabled).toBe(false);
  });

  test("engines/ が無い間は押せない", async () => {
    expect((await renderScanned(false)).disabled).toBe(true);
  });

  // フォルダでないものが居座っている状態を直すには、それを見に行くしかない。
  // 「作成」は必ず失敗するので出さない
  test("engines がフォルダでなければ、開けて、作成は出ない", async () => {
    expect((await renderScanned(true, "file")).disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "engines/ を作成" })).toBeNull();
    expect(screen.getByText("engines がフォルダではありません")).toBeTruthy();
    // 外した後に「終わった」と言うボタン。無いと、実在しなくなったパスへの「開く」しか残らない
    expect(scanButton()).toBeTruthy();
  });

  test("engines/ が在れば押せて、その場所を見せに行く", async () => {
    const button = await renderScanned(true);
    expect(button.disabled).toBe(false);

    fireEvent.click(button);

    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(`${AI_ROOT}/engines`));
    expect(notify).not.toHaveBeenCalled();
    // 成功した回は読み直さない（押すたびにディスクを走査しない）
    expect(scanAiRoot).toHaveBeenCalledTimes(1);
  });

  // エンジンのフォルダの「開く」も同じ経路を通る。押せる条件はパスが入っていることだけ
  test("エンジンのフォルダの「開く」も、その場所を見せに行く", async () => {
    await renderScanned(true);

    fireEvent.click(
      within(screen.getByRole("region", { name: "エンジンのフォルダ" })).getByRole("button", {
        name: "開く",
      }),
    );

    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(AI_ROOT));
    expect(notify).not.toHaveBeenCalled();
  });

  /**
   * 切り替えた直後に前のルートの索引が残ると、「開く」は**前のフォルダを開いて成功する**。
   * 失敗しないので、押した人には手掛かりが1つも残らない
   */
  test("ルートを選び直した直後は、前のルートの索引で開かない", async () => {
    const button = await renderScanned(true);
    pickReturns("/Users/me/ai2");
    scanAiRoot.mockReturnValue(new Promise(() => {}));

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));
    expect(button.disabled).toBe(true);
  });

  /**
   * 同じルートを選び直す回（効かなくなった外付けを繋ぎ直した等）。
   *
   * `aiRoot` が変わらないので **effect は走らない**。ここで呼ばないと、
   * 押しても何も起きないボタンになる
   */
  test("同じルートを選び直したら、読み直す", async () => {
    await renderScanned(true);
    expect(scanAiRoot).toHaveBeenCalledTimes(1);

    pickReturns(AI_ROOT);
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledTimes(2));
    expect(scanAiRoot.mock.calls[1][0]).toBe(AI_ROOT);
  });

  // 逆向き。`chooseAiRoot` は設定を書き換えてから返るので、別のルートは effect が読む。
  // ここでも呼ぶと、同じルートをディスクごと2回走査する
  test("別のルートを選んだら、そのルートの走査は1回だけ", async () => {
    await renderScanned(true);
    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue({ ...index(true), ai_root: "/Users/me/ai2" });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));
    await scanSettled();

    expect(scanAiRoot.mock.calls.filter(([root]) => root === "/Users/me/ai2")).toHaveLength(1);
  });

  // 取り消しは失敗ではない。失敗へ回すと、何もしていないのに「選択できませんでした」が出る
  test("選択を取り消したら、画面は何も変わらない", async () => {
    const button = await renderScanned(true);
    chooseAiRoot.mockResolvedValue({ success: true, data: null });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(chooseAiRoot).toHaveBeenCalled());
    expect(scanAiRoot).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false);
    expect(screen.queryByText(/できませんでした/)).toBeNull();
  });

  /**
   * 選べなかった回。**最後に読めた索引は捨てない**——ルートは変わっていないので、
   * その索引はまだ現物を指している。捨てると、選択に失敗しただけで
   * 開くボタンまで押せなくなることになる
   */
  test("選択に失敗しても、読めていた engines/ は開ける", async () => {
    const button = await renderScanned(true);
    chooseAiRoot.mockResolvedValue({ success: false, error: "dialog unavailable" });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    // 理由は1か所だけに出す（AC-T18）
    await waitFor(() =>
      expect(
        screen.getAllByText(/dialog unavailable/, { ignore: ".engineFolder__announce" }),
      ).toHaveLength(1),
    );
    expect(button.disabled).toBe(false);
  });

  // ルートごと消えている回。索引を残すと、読み直しても「あり」のままになる
  test("ルートを読めなくなったら、古い索引で開かせない", async () => {
    const button = await renderScanned(true);
    scanAiRoot.mockRejectedValue("ai_root does not exist");

    fireEvent.click(scanButton());

    await waitFor(() => expect(button.disabled).toBe(true));
    // 作成もルートの存在を検査するので、押せば同じ失敗が返るだけ
    expect(screen.queryAllByRole("button", { name: "engines/ を作成" })).toEqual([]);
    // 読めていない回に「0件」と断言しない（観測していない）
    expect(foundText()).toBe("—");
  });

  // `await` を跨ぐ呼び出しは他にもある。前のルートの失敗を新しいルートの画面に書かない
  test("ルートを切り替えた後に返る作成の失敗は、画面に書かない", async () => {
    await renderScanned(false);

    let failEnsure!: (reason: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((_, reject) => (failEnsure = reject)));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue({ ...index(true), ai_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      failEnsure("ai_root does not exist");
    });

    expect(screen.queryByText(/ai_root does not exist/)).toBeNull();
  });

  // 判定を強める方向へ動かしたときに、正常な経路が止まらないこと
  test("engines/ を作成したら、読み直して開けるようになる", async () => {
    const button = await renderScanned(false);
    expect(button.disabled).toBe(true);

    scanAiRoot.mockResolvedValue(index(true));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  // 失敗側だけ判定しても足りない。**成功して返る回**が普通の経路
  test("ルートを切り替えた後に返る作成の成功は、新しいルートの画面を壊さない", async () => {
    await renderScanned(false);

    let finishEnsure!: (path: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((r) => (finishEnsure = r)));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue({ ...index(true), ai_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishEnsure("");
    });

    // 新しいルートの索引がそのまま残る（前のルートのスキャンで上書きしない）
    expect(screen.getByTitle("engines/ を開く")).toBeTruthy();
    expect((screen.getByTitle("engines/ を開く") as HTMLButtonElement).disabled).toBe(false);
  });

  /**
   * 作成の判定は、**成功と区別できる形**で返らないといけない。
   *
   * `null`（成功）に寄せると、呼び出し元は打った名前を消す。
   * 旧ルートでは作られているかもしれないのに、新しいルートの一覧には出ないので、
   * 利用者には「打ち直したのに何も起きなかった」ようにしか見えない
   */
  test("作成の途中でルートを切り替えても、打った名前を消さない", async () => {
    scanAiRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });

    let finishCreate!: (created: CreateResult) => void;
    createAiProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: true, data: `${AI_ROOT}/Suisho` });
    });

    expect((screen.getByPlaceholderText("名前を入力") as HTMLInputElement).value).toBe("Suisho");
    // 名前は悪くないので、欄も赤くしない。**空であることまで見る**——
    // `"stale"` を名前の失敗に寄せると、ここに `describeFsError` の文言が入る
    expect(createError()).toBe("");
  });

  // エンジンが0件の回は、作成の節を出さない（Q-014。今と同じ）。「次にやること」もエンジンを置かせる
  test("エンジンが0件なら、作成の節を出さない", async () => {
    await renderScanned(true);

    expect(screen.queryByRole("region", { name: "評価関数と定跡のフォルダを作成" })).toBeNull();
    expect(screen.queryByPlaceholderText("名前を入力")).toBeNull();
    expect(nextTitle()).toBe("エンジン実行ファイルを置いてください");
  });

  // 名前を直せば通る失敗は、欄のそばに出す（`failure-surfacing.md` の F-14）。打った文字列は残す
  test("名前の失敗は欄のそばに出て、打った名前は残る", async () => {
    scanAiRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho/A" } });
    createAiProfileDirs.mockResolvedValue({
      success: false,
      error: { code: "invalid_name_separator" },
    });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(createError()).toBe("名前に / や \\ は使えません"));
    expect((screen.getByPlaceholderText("名前を入力") as HTMLInputElement).value).toBe("Suisho/A");
    // 読み取りは成功しているので、失敗の題へは回さない
    expect(badgeText()).toBeUndefined();
    expect(nextTitle()).not.toBe("フォルダを作成できませんでした");
  });

  test("作れたら、打った名前は消える", async () => {
    scanAiRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() =>
      expect((screen.getByPlaceholderText("名前を入力") as HTMLInputElement).value).toBe(""),
    );
  });

  /**
   * 宛先を失った回は、**欄の赤字も動かさない**。
   *
   * 赤字を消すのを `await` の前に置くと、この回は「前の失敗の赤字を消しただけ」で返る——
   * 直すべき理由だけが画面から消えて、直すべき文字列が残る
   */
  test("宛先を失っても、前の失敗の赤字は消さない", async () => {
    scanAiRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    const input = screen.getByPlaceholderText("名前を入力");
    fireEvent.change(input, { target: { value: "Suisho/A" } });
    createAiProfileDirs.mockResolvedValue({
      success: false,
      error: { code: "invalid_name_separator" },
    });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    await waitFor(() =>
      expect(document.querySelector(".engineFolder__createError")?.textContent).not.toBe(""),
    );

    // 名前を直さずにもう一度押し、その最中にルートを切り替える
    let finishCreate!: (created: CreateResult) => void;
    createAiProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: true, data: `${AI_ROOT}/Suisho/A` });
    });

    expect(document.querySelector(".engineFolder__createError")?.textContent).toBe(
      "名前に / や \\ は使えません",
    );
  });

  /**
   * 宛先を失っても、**旧ルートで何が起きたかは分かっている**。
   *
   * 黙ると「失敗した」ようにしか見えず、もう一度押して新しいルートにもう1つ作ることになる
   */
  test("宛先を失った作成は、旧ルートでの結果を通知に出す", async () => {
    scanAiRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });

    let finishCreate!: (created: CreateResult) => void;
    createAiProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: true, data: `${AI_ROOT}/Suisho` });
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: "info",
        presentation: "toast",
        autoDismiss: true,
        title: "前のフォルダに「Suisho」を作成しました",
        body: "切り替える前のエンジンのフォルダでの結果です",
        // 連打しても1枚にまとめる。鍵にルートと名前が入っていないと別のフォルダの回までまとめる
        dedupeKey: `create-profile:${AI_ROOT}/Suisho`,
      }),
    );
  });

  /**
   * 落ちて返った回。**tier まで同じにしない。**
   *
   * 6秒で消える通知で成功と失敗の差が題の末尾の1語だけになると、
   * 作れていないのに「作れた」と読んで先へ進み、どのルートにもそのフォルダが無い
   */
  test("宛先を失った作成が落ちていたら、tier も文面も分ける", async () => {
    scanAiRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });

    let finishCreate!: (created: CreateResult) => void;
    createAiProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: false, error: { code: "already_exists" } });
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: "warning",
        title: "前のフォルダに「Suisho」を作成できませんでした",
        body: "同じ名前で作成し直せます",
      }),
    );
  });

  /**
   * 名前で落ちた回。**「同じ名前で作り直せます」は嘘になる。**
   *
   * 同じ名前では何度やっても通らないうえ、欄には「名前に / や \ は使えません」が
   * 残っている（宛先を失った回は赤字を動かさないので）——2つの文言が正面から食い違う
   */
  test("宛先を失った作成が名前で落ちていたら、本文で名前を直させる", async () => {
    scanAiRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho/A" } });

    let finishCreate!: (created: CreateResult) => void;
    createAiProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: false, error: { code: "invalid_name_separator" } });
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: "warning",
        body: "名前を直してから作成し直してください",
      }),
    );
  });

  // `warnings` は `engines/` が使えるときだけ「配下に置いてください」と言う
  test("engines/ が在ってエンジンが0件なら、置き場を案内する", async () => {
    await renderScanned(true);

    expect(
      screen.getByText(/エンジン実行ファイルが未検出です/, { ignore: ".engineFolder__announce" }),
    ).toBeTruthy();
  });

  // 置いたのが別の OS 向けだけなら、このマシンで使えるエンジンは0件
  test("別の OS 向けと読めないものしか無ければ、未検出と言う", async () => {
    scanAiRoot.mockResolvedValue({
      ...index(true),
      engines: [
        {
          entry: "YaneuraOu_AVX2.exe",
          path: `${AI_ROOT}/engines/YaneuraOu_AVX2.exe`,
          kind: "file",
          launchability: "wrongPlatform",
        },
        {
          entry: "locked/",
          path: `${AI_ROOT}/engines/locked`,
          kind: "dir",
          launchability: "unreadable",
        },
      ],
    });
    render(<EngineFolderSections />);
    await scanSettled();

    expect(
      screen.getByText(/エンジン実行ファイルが未検出です/, { ignore: ".engineFolder__announce" }),
    ).toBeTruthy();
    expect(screen.queryByText("検出済み")).toBeNull();
  });

  test("engines がフォルダでなければ、その中へ置けとは言わない", async () => {
    await renderScanned(true, "file");

    expect(screen.queryByText(/エンジン実行ファイルが未検出です/)).toBeNull();
    // 出るのは外させるほうの一言だけ（「次にやること」と「検出された問題」の2箇所に出る）
    expect(screen.getAllByText(/engines がフォルダではありません/).length).toBeGreaterThan(0);
  });

  /**
   * `currentRootRef` をルートが変わる場所で書くこと。
   *
   * 作成の失敗と成功の2本は間に `waitFor` を挟むのでレンダが走り、レンダで書く形でも通る。
   * 選び直しの直後に返る継続は再レンダより先に走るので、そこで判定できないと前のルートの走査が
   * 新しい画面を上書きする
   */
  test("選び直しと作成が続けて返っても、前のルートでは読み直さない", async () => {
    await renderScanned(false);

    let finishEnsure!: (path: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((r) => (finishEnsure = r)));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    let finishPick!: (picked: PickResult) => void;
    chooseAiRoot.mockImplementation(() => new Promise((r) => (finishPick = r)));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(chooseAiRoot).toHaveBeenCalled());

    scanAiRoot.mockResolvedValue({ ...index(true), ai_root: "/Users/me/ai2" });

    // **間に `waitFor` を置かない。** 2つの継続を続けて走らせる
    await act(async () => {
      aiRootValue.current = "/Users/me/ai2";
      finishPick({ success: true, data: "/Users/me/ai2" });
      finishEnsure("");
    });

    // 初回のぶんを除くと、走ったのは新しいルートだけ
    expect(scanAiRoot.mock.calls.map(([root]) => root).slice(1)).toEqual(["/Users/me/ai2"]);
  });

  // 読み直しは指示なしにも走るので、古い要求の結果が後から届く並びが現実にある
  test("追い越されたスキャンの結果は捨てる", async () => {
    const button = await renderScanned(true);

    let resolveStale!: (index: AiRootIndex) => void;
    scanAiRoot.mockReturnValueOnce(new Promise((r) => (resolveStale = r)));
    fireEvent.click(scanButton());
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledTimes(2));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue({ ...index(true), ai_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      resolveStale(index(true));
    });

    // 新しいルートの結果が入るのを待つ。捨て損ねた古い結果は書き換わらないので、待っても落ちる
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  /**
   * 追い越された要求は**落ちて返ることもある**（切り替える前のルートが消えていた回）。
   *
   * 成功側だけ判定すると、その `catch` が新しいルートの画面に
   * 「エンジンのフォルダを読み込めませんでした」を書き、`last` まで捨てて開くボタンを押せなくする
   */
  test("追い越されたスキャンの失敗も捨てる", async () => {
    const button = await renderScanned(true);

    let rejectStale!: (reason: string) => void;
    scanAiRoot.mockReturnValueOnce(new Promise((_, reject) => (rejectStale = reject)));
    fireEvent.click(scanButton());
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledTimes(2));

    pickReturns("/Users/me/ai2");
    scanAiRoot.mockResolvedValue({ ...index(true), ai_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      rejectStale("ai_root does not exist");
    });

    await waitFor(() => expect(button.disabled).toBe(false));
    expect(screen.queryByText(/ai_root does not exist/)).toBeNull();
  });

  test("見せられなかったら通知に出る。本文にできない指示を書かない", async () => {
    revealInFileManager.mockResolvedValue({ success: false, error: "os error 2" });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    fireEvent.click(await renderScanned(true));

    await waitFor(() => expect(notify).toHaveBeenCalled());
    const request = notify.mock.calls[0][0];

    expect(request).toMatchObject({ tier: "info", presentation: "toast", autoDismiss: true });
    // 連打しても1枚にまとまること。鍵にパスが入っていないと別のフォルダの失敗までまとめる
    expect(request).toHaveProperty("dedupeKey", `reveal:${AI_ROOT}/engines`);
    // どのフォルダかは題で言う。本文は6秒で読み切れる1行に収める
    expect(request).toHaveProperty("title", "engines/を開けませんでした");

    const body = "body" in request ? (request.body ?? "") : "";
    expect(body.length).toBeLessThanOrEqual(40);
    // 無いフォルダを探させないこと。失敗の理由は環境で変わる
    expect(body).not.toContain("開いてください");
    // 内部の語もパスも本文に出さない
    expect(body).not.toContain("os error");
    expect(body).not.toContain(AI_ROOT);

    // 開けたはずのものが開けないなら索引が古い。読み直さないと、
    // 消えたフォルダを作り直すボタンが画面に出ない
    expect(scanAiRoot).toHaveBeenCalledTimes(2);

    // 画面に出さない代わりに、理由はログに残す
    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining("[EngineFolderSections]"),
      `${AI_ROOT}/engines`,
      "os error 2",
    );
    logged.mockRestore();
  });
});

/** エンジンのフォルダの題に添えた1語。要素に役割が無いので class で引く。何も言っていなければ `undefined` */
function badgeText() {
  return foldButton(FOLDER)?.querySelector(".sbadge")?.textContent;
}

/** 「次にやること」の区画。出ていなければ `null` */
function nextBlock() {
  return document.querySelector<HTMLElement>(".engineFolder__next");
}

function nextTitle() {
  return nextBlock()?.querySelector(".engineFolder__nextTitle")?.textContent ?? null;
}

function nextDesc() {
  return nextBlock()?.querySelector(".engineFolder__nextDesc")?.textContent ?? null;
}

function nextButtons() {
  const block = nextBlock();
  return block
    ? within(block)
        .queryAllByRole("button")
        .map((b) => b.textContent)
    : [];
}

function next() {
  return within(nextBlock()!);
}

/** 見つかったものの数の行 */
function foundText() {
  return document.querySelector(".engineFolder__count")?.textContent;
}

/** 見つかったものの行の「もう一度読み込む」。読み上げで検討プリセットのものと分ける（AC-T22） */
function foundRescan() {
  return screen.queryByRole("button", { name: "エンジンのフォルダをもう一度読み込む" });
}

function createError() {
  return document.querySelector(".engineFolder__createError")?.textContent;
}

/** 節の外の、見えない読み上げの領域 */
function announcer(role: "alert" | "status") {
  return document.querySelector<HTMLElement>(`.engineFolder__announce[role="${role}"]`);
}

function announced(role: "alert" | "status") {
  return announcer(role)?.textContent;
}

const FOLDER = "エンジンのフォルダ";
const CREATE = "評価関数と定跡のフォルダを作成";
const RULES = "フォルダの決まり";

/**
 * 閉じられる節の開閉のボタン。題で始まる名前のボタンは「エンジンのフォルダを開く」もあるので、
 * 開閉を持つものに絞る
 */
function foldButton(title: string) {
  return screen
    .queryAllByRole("button", { name: new RegExp(`^${title}`) })
    .find((button) => button.hasAttribute("aria-expanded"));
}

/** 閉じられる節の開閉。節が出ていなければ `null` */
function isOpen(title: string) {
  const button = foldButton(title);
  return button ? button.getAttribute("aria-expanded") === "true" : null;
}

function toggleFold(title: string) {
  fireEvent.click(foldButton(title)!);
}

type FolderFiles = { evalFiles?: number; bookFiles?: number };

/** 評価関数と定跡のフォルダを1つ持つ索引。ファイルの数を変えて欠けを作る */
function indexWithFolder(name: string, { evalFiles = 1, bookFiles = 1 }: FolderFiles = {}) {
  const files = (dir: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      entry: `${i}.bin`,
      path: `${AI_ROOT}/${name}/${dir}/${i}.bin`,
      kind: "file" as const,
    }));
  return {
    ...indexWithEngine(),
    profiles: [
      {
        name,
        path: `${AI_ROOT}/${name}`,
        has_eval_dir: true,
        has_book_dir: true,
        eval_files: files("eval", evalFiles),
        eval_options: [],
        eval_options_outside_eval: false,
        book_files: files("book", bookFiles),
      },
    ],
  };
}

/**
 * 走査の結果が画面に入るまで待つ。
 *
 * 「読み込み中…」が消えることは目印にできない。その文字は「エンジンのフォルダ」の節の中にあり、
 * 節は読み終えるまで閉じているので、読んでいる間も画面に無い
 */
async function scanSettled() {
  await waitFor(() => expect(scanAiRoot).toHaveBeenCalled());
  await act(async () => {});
}

async function renderIndex(scanned: AiRootIndex) {
  scanAiRoot.mockResolvedValue(scanned);
  render(<EngineFolderSections />);
  await scanSettled();
}

describe("エンジンのフォルダの題に添える語", () => {
  test("ルートが無ければ未設定で、走査しない", async () => {
    aiRootValue.current = "";
    render(<EngineFolderSections />);

    expect(badgeText()).toBe("未設定");
    expect(scanAiRoot).not.toHaveBeenCalled();
  });

  // 今の「診断中…」は出さない（AC-T19）
  test("読んでいる間は何も言わない", () => {
    scanAiRoot.mockReturnValue(new Promise(() => {}));
    render(<EngineFolderSections />);

    expect(badgeText()).toBeUndefined();
  });

  test("読めなければエラー", async () => {
    scanAiRoot.mockRejectedValue("読めません");
    render(<EngineFolderSections />);

    await waitFor(() => expect(badgeText()).toBe("エラー"));
  });

  test("評価関数の無いフォルダがあれば注意あり", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0 }));

    expect(badgeText()).toBe("注意あり");
  });

  // 定跡は任意（AC-T6）
  test("定跡の無いフォルダしか無ければ何も言わない", async () => {
    await renderIndex(indexWithFolder("Suisho", { bookFiles: 0 }));

    expect(badgeText()).toBeUndefined();
  });
});

describe("エンジンのフォルダの「検出された問題」", () => {
  function warnings() {
    return [...document.querySelectorAll(".engineFolder__warning")].map((w) => w.textContent);
  }

  test("engines/ が無ければ作成を案内し、置き場の話はしない", async () => {
    await renderIndex(index(false));

    expect(warnings()).toEqual(["engines/ が見つかりません。『engines/ を作成』で生成できます。"]);
  });

  test("engines がフォルダでなければ、同じ名前のものを外させる", async () => {
    await renderIndex(index(true, "file"));

    expect(warnings()).toEqual([
      "engines がフォルダではありません。同じ名前のものを削除してください。",
    ]);
  });

  // 定跡が無いことは言わない（定跡は任意。判断ログ7）
  test("評価関数が無ければ、そのフォルダの名前で置き場を言い、定跡が無いことは言わない", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0, bookFiles: 0 }));

    expect(warnings()).toEqual([
      "「Suisho」: 評価関数が未検出です（Suisho/eval/ に nn.bin などを置いてください）。",
    ]);
  });

  test("eval_options.txt が eval/ の外にあれば、中に置かないと読まれないと言う（AC-E3）", async () => {
    const scanned = indexWithFolder("Tuyoura");
    scanned.profiles[0].eval_options_outside_eval = true;
    await renderIndex(scanned);

    expect(warnings()).toEqual([
      "「Tuyoura」: eval_options.txt が eval/ の外にあります。eval/ の中に置かないとエンジンに読まれません。",
    ]);
  });

  // 「もう一度読み込む」で見つかった問題が読み上げられるように、領域は問題が無いときから在る
  test("問題は読み上げの領域に出し、領域は問題が無いときから在る", async () => {
    await renderIndex(index(true, "file"));
    expect(announced("status")).toContain("engines がフォルダではありません。");

    cleanup();
    await renderIndex(indexWithFolder("Suisho"));
    toggleFold(FOLDER);
    expect(announced("status")).toBe("");
  });

  test("読み直している間は前の一覧を出さない", async () => {
    await renderIndex(index(true));
    expect(warnings()).toHaveLength(1);

    scanAiRoot.mockReturnValue(new Promise(() => {}));
    fireEvent.click(scanButton());

    expect(warnings()).toEqual([]);
  });
});

describe("エンジンのフォルダの「次にやること」", () => {
  // AC-T7
  test("ルートが無ければフォルダの選択を勧め、フォルダの決まりを開いておく", async () => {
    aiRootValue.current = "";
    chooseAiRoot.mockResolvedValue({ success: true, data: null });
    render(<EngineFolderSections />);

    expect(nextTitle()).toBe("エンジンのフォルダを選択してください");
    expect(nextDesc()).toBe(
      "エンジン・評価関数・定跡を置くフォルダを1つ選択してください。新しく作成した空のフォルダから始めます。",
    );
    expect(nextButtons()).toEqual(["フォルダを選択…"]);
    expect(isOpen(RULES)).toBe(true);

    fireEvent.click(next().getByRole("button", { name: "フォルダを選択…" }));
    await waitFor(() => expect(chooseAiRoot).toHaveBeenCalledTimes(1));
  });

  // AC-T19
  test("読んでいる間は出さず、見つかったものは読み込み中と言う", () => {
    scanAiRoot.mockReturnValue(new Promise(() => {}));
    render(<EngineFolderSections />);
    toggleFold(FOLDER);

    expect(nextBlock()).toBeNull();
    expect(foundText()).toBe("読み込み中…");
  });

  // AC-T18
  test("読めなければ種類の題と次にすることを読み上げ、理由は1か所だけに出す", async () => {
    scanAiRoot.mockRejectedValue(new Error("ルートがありません"));
    render(<EngineFolderSections />);

    await waitFor(() => expect(nextTitle()).toBe("エンジンのフォルダを読み込めませんでした"));
    expect(nextDesc()).toBe(
      "フォルダがあるか（外付けならつながっているか）を確認して、「もう一度読み込む」を押してください（ルートがありません）",
    );
    expect(nextButtons()).toEqual(["もう一度読み込む", "選択…"]);
    expect(announced("alert")).toContain("エンジンのフォルダを読み込めませんでした");
    // 画面に出る理由は1つ。読み上げの領域は見えない
    expect(
      screen.getAllByText(/ルートがありません/, { ignore: ".engineFolder__announce" }),
    ).toHaveLength(1);
    // 前の結果が無いので、数は言わない
    expect(foundText()).toBe("—");

    scanAiRoot.mockClear();
    scanAiRoot.mockResolvedValue(index(true));
    fireEvent.click(next().getByRole("button", { name: "もう一度読み込む" }));
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith(AI_ROOT));
    await waitFor(() => expect(badgeText()).toBe("注意あり"));
    expect(screen.queryByText(/ルートがありません/)).toBeNull();
    expect(announced("alert")).toBe("");
  });

  // 読み上げの領域は閉じられる本文の外に置く。本文の中だと、最初の読み込みが失敗した回に、節が開くのと同じ描画で
  // 領域と中身が一緒に入り、読まれるかが実装依存になる
  test("失敗を読み上げる領域は、失敗の前から同じ要素として在る", async () => {
    let fail!: (reason: Error) => void;
    scanAiRoot.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    render(<EngineFolderSections />);
    const before = announcer("alert");
    expect(before).not.toBeNull();

    await act(async () => fail(new Error("ルートがありません")));

    expect(announcer("alert")).toBe(before);
    expect(before!.textContent).toContain("エンジンのフォルダを読み込めませんでした");
  });

  // AC-T20
  test("選ぶダイアログが落ちたら、選択の題にする", async () => {
    await renderIndex(index(true));
    chooseAiRoot.mockResolvedValue({ success: false, error: "dialog unavailable" });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(nextTitle()).toBe("エンジンのフォルダを選択できませんでした"));
    expect(nextDesc()).toBe("もう一度選択してください（dialog unavailable）");
    expect(nextButtons()).toEqual(["選択…"]);
  });

  // AC-T20。フォルダを選んでいない人が選択で落ちたとき、未設定の案内で失敗を隠さない
  test("フォルダを選んでいないときも、選ぶダイアログの失敗を出す", async () => {
    aiRootValue.current = "";
    render(<EngineFolderSections />);
    chooseAiRoot.mockResolvedValue({ success: false, error: "dialog unavailable" });

    fireEvent.click(next().getByRole("button", { name: "フォルダを選択…" }));

    await waitFor(() => expect(nextTitle()).toBe("エンジンのフォルダを選択できませんでした"));
    expect(nextDesc()).toBe("もう一度選択してください（dialog unavailable）");
    expect(badgeText()).toBe("エラー");
    expect(announced("alert")).toContain("dialog unavailable");
  });

  // AC-T20。作成の失敗に「読み込めませんでした」と付けると、読めているのに嘘になる
  test("engines/ の作成が落ちたら、作成の題にする", async () => {
    await renderIndex(index(false));
    ensureEnginesDir.mockRejectedValue(new Error("作れません"));

    fireEvent.click(next().getByRole("button", { name: "engines/ を作成" }));

    await waitFor(() => expect(nextTitle()).toBe("フォルダを作成できませんでした"));
    expect(nextDesc()).toBe(
      "「もう一度読み込む」でフォルダの状態を読み直してから、もう一度作成してください（作れません）",
    );
    expect(nextButtons()).toEqual(["もう一度読み込む"]);
    expect(screen.queryByText(/読み込めませんでした/)).toBeNull();
  });

  test("engines がフォルダでなければ、開いて確認させる", async () => {
    await renderIndex(index(true, "symlink"));

    expect(nextTitle()).toBe("engines がフォルダではありません");
    expect(nextButtons()).toEqual(["engines/ を開く", "もう一度読み込む"]);

    fireEvent.click(next().getByRole("button", { name: "engines/ を開く" }));
    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(`${AI_ROOT}/engines`));
  });

  test("engines/ が無ければ作成を主にし、エンジンのフォルダを開けるようにする", async () => {
    await renderIndex(index(false));

    expect(nextTitle()).toBe("engines/ フォルダを作成してください");
    expect(nextButtons()).toEqual(["engines/ を作成", "エンジンのフォルダを開く"]);

    fireEvent.click(next().getByRole("button", { name: "エンジンのフォルダを開く" }));
    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(AI_ROOT));

    fireEvent.click(next().getByRole("button", { name: "engines/ を作成" }));
    await waitFor(() => expect(ensureEnginesDir).toHaveBeenCalledWith(AI_ROOT));
  });

  test("エンジンが0件なら、置き場を開いて読み直させる", async () => {
    await renderIndex(index(true));

    expect(nextTitle()).toBe("エンジン実行ファイルを置いてください");
    expect(nextButtons()).toEqual(["engines/ を開く", "もう一度読み込む"]);
  });

  test("評価関数と定跡のフォルダが0件なら、名前の欄へ運ぶ", async () => {
    await renderIndex(indexWithEngine());

    expect(nextTitle()).toBe("評価関数と定跡のフォルダを作成してください");
    expect(nextDesc()).toBe("名前を入力して作成すると、中に eval/ と book/ も作成します。");
    expect(nextButtons()).toEqual(["名前を入力"]);

    fireEvent.click(next().getByRole("button", { name: "名前を入力" }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText("名前を入力"));
  });

  test("評価関数の無いフォルダがあれば、その名前で置き場を言う", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0 }));

    expect(nextTitle()).toBe("「Suisho」に評価関数を置いてください");
    expect(nextDesc()).toBe(
      "エンジンのフォルダの場所を表示します。その中の Suisho/eval/ に nn.bin などを置いてから、もう一度読み込んでください。",
    );
    expect(nextButtons()).toEqual(["エンジンのフォルダを開く", "もう一度読み込む"]);
  });

  // 全部そろったときに出していた「…完成しています」の一文は、もう出さない（AC-T6）
  test("全部そろったら出さない。定跡が無くても同じ", async () => {
    await renderIndex(indexWithFolder("Suisho", { bookFiles: 0 }));
    toggleFold(FOLDER);

    expect(nextBlock()).toBeNull();
    expect(screen.queryByText(/完成/)).toBeNull();
  });
});

describe("エンジンのフォルダの見つかったもの", () => {
  test("自分の OS 向けのエンジンと、評価関数と定跡のフォルダを数える", async () => {
    await renderIndex({
      ...indexWithFolder("A"),
      engines: [
        { entry: "win.exe", path: "/w", kind: "file", launchability: "wrongPlatform" },
        { entry: "bad", path: "/b", kind: "file", launchability: "unreadable" },
        { entry: "off", path: "/o", kind: "file", launchability: "notExecutable" },
      ],
    });
    toggleFold(FOLDER);

    expect(foundText()).toBe("エンジン 1件・評価関数と定跡のフォルダ 1件");
  });

  // AC-T8
  test("engines/ にエンジンを置いて読み直すと、エンジンの数が増える", async () => {
    await renderIndex(index(true));
    expect(foundText()).toBe("エンジン 0件・評価関数と定跡のフォルダ 0件");

    scanAiRoot.mockResolvedValue(indexWithEngine());
    fireEvent.click(scanButton());

    await waitFor(() => expect(foundText()).toBe("エンジン 1件・評価関数と定跡のフォルダ 0件"));
  });

  test("ルートが無ければ行を出さない", () => {
    aiRootValue.current = "";
    render(<EngineFolderSections />);

    expect(foundText()).toBeUndefined();
  });

  // AC-T22
  test("行の「もう一度読み込む」は、エンジンのフォルダを読み直すと読み上げる", async () => {
    await renderIndex(indexWithFolder("Suisho"));
    toggleFold(FOLDER);
    scanAiRoot.mockClear();

    fireEvent.click(foundRescan()!);

    expect(foundRescan()!.textContent).toBe("もう一度読み込む");
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith(AI_ROOT));
  });

  // AC-T21。同じ働きのボタンを2つ並べない
  test("「次にやること」が読み直しを出している間は、行に出さない", async () => {
    await renderIndex(index(true));
    expect(nextButtons()).toContain("もう一度読み込む");
    expect(foundRescan()).toBeNull();

    cleanup();
    scanAiRoot.mockRejectedValue("読めません");
    render(<EngineFolderSections />);
    await waitFor(() => expect(badgeText()).toBe("エラー"));
    expect(foundRescan()).toBeNull();

    cleanup();
    await renderIndex(indexWithEngine());
    expect(nextButtons()).not.toContain("もう一度読み込む");
    expect(foundRescan()).not.toBeNull();
  });

  test("読み直している間は押せない", async () => {
    await renderIndex(indexWithEngine());
    scanAiRoot.mockReturnValue(new Promise(() => {}));

    fireEvent.click(foundRescan()!);

    expect((foundRescan() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("エンジンのフォルダの3つの節の開閉", () => {
  /**
   * うまくいっている人には1行だけを見せ、プリセットの一覧を押し下げない（利用者、2026-12-06）。
   * 作成と決まりは、エンジンのフォルダの節が閉じている間は出さない
   */
  test("全部そろっていれば、エンジンのフォルダを閉じ、残りの2つを出さない", async () => {
    await renderIndex(indexWithFolder("Suisho", { bookFiles: 0 }));

    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([false, null, null]);
    expect(screen.queryByText("場所")).toBeNull();

    // AC-T6。開くと、場所・見つかったもの・ガイドの行だけ。作成と決まりは閉じている
    toggleFold(FOLDER);
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, false, false]);
    expect(nextBlock()).toBeNull();
    expect(document.querySelector(".engineFolder__warnings")).toBeNull();
    expect(screen.getByText("場所")).toBeTruthy();
    expect(screen.getByText("見つかったもの")).toBeTruthy();
    expect(screen.getByRole("button", { name: "ガイドを開く" })).toBeTruthy();
  });

  test("開き直すと、既定の開閉に戻る", async () => {
    await renderIndex(indexWithFolder("Suisho"));
    toggleFold(FOLDER);
    toggleFold(RULES);
    cleanup();

    await renderIndex(indexWithFolder("Suisho"));
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([false, null, null]);
  });

  test("エンジンが0件なら、エンジンのフォルダと決まりを開き、作成は出さない", async () => {
    await renderIndex(index(true));

    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, null, true]);
  });

  test("読めなければ、エンジンのフォルダを開く", async () => {
    scanAiRoot.mockRejectedValue("読めません");
    render(<EngineFolderSections />);

    await waitFor(() => expect(isOpen(FOLDER)).toBe(true));
  });

  test("やり残しが無く問題だけがあれば、エンジンのフォルダだけを開く", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0 }));

    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, false, false]);
  });

  // AC-T9
  test("フォルダが0件なら作成を開き、作成が通っても開いたままにする", async () => {
    await renderIndex(indexWithEngine());
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, true, true]);

    scanAiRoot.mockResolvedValue(indexWithFolder("Suisho"));
    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(foundText()).toBe("エンジン 1件・評価関数と定跡のフォルダ 1件"));
    expect(createAiProfileDirs).toHaveBeenCalledWith(AI_ROOT, "Suisho");
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, true, true]);
  });

  // 既定は最初に読み終えたときに1回だけ決める（判断ログ11）
  test("一度閉じたら、やり残しができても閉じたままにする", async () => {
    await renderIndex(index(true));
    toggleFold(RULES);

    scanAiRoot.mockResolvedValue(index(false));
    fireEvent.click(scanButton());
    await waitFor(() => expect(nextTitle()).toBe("engines/ フォルダを作成してください"));

    expect(isOpen(RULES)).toBe(false);
  });

  test("読み終えるまでは開かず、読み終えたら決める", async () => {
    let finish!: (index: AiRootIndex) => void;
    scanAiRoot.mockReturnValue(new Promise((r) => (finish = r)));
    render(<EngineFolderSections />);
    expect(isOpen(FOLDER)).toBe(false);

    await act(async () => finish(index(true)));
    expect([isOpen(FOLDER), isOpen(RULES)]).toEqual([true, true]);
  });

  // 押した節だけが押した側に従う。押していない節は、読み終えたときの既定で決まる
  test("読み終える前にフォルダの節を開いても、決まりの節は既定で開く", async () => {
    let finish!: (index: AiRootIndex) => void;
    scanAiRoot.mockReturnValue(new Promise((r) => (finish = r)));
    render(<EngineFolderSections />);
    toggleFold(FOLDER);

    await act(async () => finish(index(true)));

    expect([isOpen(FOLDER), isOpen(RULES)]).toEqual([true, true]);
  });

  // AC-T23
  test("作成を閉じた後で「名前を入力」を押すと、開いて欄へ運ぶ", async () => {
    await renderIndex(indexWithEngine());
    toggleFold(CREATE);
    expect(screen.queryByPlaceholderText("名前を入力")).toBeNull();

    fireEvent.click(next().getByRole("button", { name: "名前を入力" }));

    expect(isOpen(CREATE)).toBe(true);
    expect(document.activeElement).toBe(screen.getByPlaceholderText("名前を入力"));
  });

  // AC-T23。閉じたままだと赤字が描かれない
  test("作成の途中で閉じても、名前のせいで落ちたら開いて赤字を出す", async () => {
    await renderIndex(indexWithEngine());
    let finishCreate!: (created: CreateResult) => void;
    createAiProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "a/b" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    toggleFold(CREATE);

    await act(async () => {
      finishCreate({ success: false, error: { code: "invalid_name_separator" } });
    });

    expect(isOpen(CREATE)).toBe(true);
    expect(createError()).toBe("名前に / や \\ は使えません");
  });

  // 作成の節は「エンジンのフォルダ」を開いている間だけ描くので、両方を開く
  test("作成の途中でフォルダの節を閉じても、名前のせいで落ちたら開いて赤字を出す", async () => {
    await renderIndex(indexWithEngine());
    let finishCreate!: (created: CreateResult) => void;
    createAiProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "a/b" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    toggleFold(FOLDER);

    await act(async () => {
      finishCreate({ success: false, error: { code: "invalid_name_separator" } });
    });

    expect([isOpen(FOLDER), isOpen(CREATE)]).toEqual([true, true]);
    expect(createError()).toBe("名前に / や \\ は使えません");
  });
});

// 節どうしの区切り（`SSection.scss` の `& + &`）は隣どうしでしか引かれない。断片の最上位に節でないものを
// 挟むと、後ろの「詰み探索」の上の線と余白が消える
describe("タブの直下に並ぶ形", () => {
  test.each([
    ["閉じている", false, indexWithFolder("Suisho")],
    ["開いている", true, indexWithEngine()],
  ])("%s間も、後ろの節との区切りが引かれる", async (_, open, scanned) => {
    scanAiRoot.mockResolvedValue(scanned);
    render(
      <div>
        <EngineFolderSections />
        <section className="sui-section" data-testid="after" />
      </div>,
    );
    await scanSettled();

    expect(isOpen(FOLDER)).toBe(open);
    expect(screen.getByTestId("after").matches(".sui-section + .sui-section")).toBe(true);
  });
});

describe("フォルダの決まり", () => {
  // 字下げだけで入れ子を見せると、読み上げでは平らな行になり、どのフォルダの中かが伝わらない
  test("例の木は入れ子のリストで、ファイルは入っているフォルダの項目の中にある", async () => {
    await renderIndex(indexWithEngine());
    const tree = within(screen.getByRole("region", { name: RULES })).getByRole("list", {
      name: "例",
    });
    const pathOf = (name: string) => {
      const names: string[] = [];
      let item = within(tree).getByText(name).closest("li");
      while (item && tree.contains(item)) {
        names.unshift(item.querySelector(".folderRules__mono")!.textContent!);
        item = item.parentElement?.closest("li") ?? null;
      }
      return names;
    };

    expect(pathOf("nn.bin")).toEqual(["shogi-ai/", "suisho5/", "eval/", "nn.bin"]);
    expect(pathOf("user_book1.db")).toEqual(["shogi-ai/", "suisho5/", "book/", "user_book1.db"]);
  });

  // AC-T10。eval_options.txt の置き場は、ここで言う（eval-files.md の AC-E4 から移した）
  test("置く場所の表と、eval_options.txt を eval/ に置くことを言う", async () => {
    await renderIndex(index(true));
    const rules = within(screen.getByRole("region", { name: RULES }));

    expect(
      rules.getAllByRole("row").map((row) => [...row.children].map((cell) => cell.textContent)),
    ).toEqual([
      ["置く場所", "置くもの", "例"],
      ["engines/", "エンジン", "YaneuraOu-…"],
      ["<名前>/eval/", "評価関数", "nn.bin"],
      ["<名前>/book/", "定跡（任意）", "user_book1.db"],
    ]);
    expect(rules.getByText(/eval_options\.txt は eval\/ に置きます。/)).toBeTruthy();
    expect(
      rules.getByText(/エンジンは engines\/ の直下か、1階層下のフォルダに置きます。/),
    ).toBeTruthy();
    expect(rules.getByText("評価関数の推奨設定（あれば）")).toBeTruthy();
  });
});

describe("評価関数と定跡のフォルダの作成の欄", () => {
  test("空の名前では呼ばず、作成のボタンも押せない", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");

    expect((screen.getByRole("button", { name: "作成" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});

    expect(createAiProfileDirs).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
  });

  test("Enter で作り、名前の前後の空白は落として渡す", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");

    fireEvent.change(input, { target: { value: " Suisho " } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(createAiProfileDirs).toHaveBeenCalledWith(AI_ROOT, "Suisho"));
  });

  test("Enter 以外のキーでは作らない", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");

    fireEvent.change(input, { target: { value: "Suisho" } });
    fireEvent.keyDown(input, { key: "a" });
    await act(async () => {});

    expect(createAiProfileDirs).not.toHaveBeenCalled();
  });

  test("作っている間の Enter の連打は1回にまとめる", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");
    createAiProfileDirs.mockReturnValue(new Promise(() => {}));

    fireEvent.change(input, { target: { value: "Suisho" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});

    expect(createAiProfileDirs).toHaveBeenCalledTimes(1);
  });

  test("打ち直すと前の赤字が消える", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");
    createAiProfileDirs.mockResolvedValue({
      success: false,
      error: { code: "invalid_name_separator" },
    });

    fireEvent.change(input, { target: { value: "a/b" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    await waitFor(() => expect(createError()).not.toBe(""));
    expect(input.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(input, { target: { value: "ab" } });
    expect(createError()).toBe("");
  });

  test("名前では直せない失敗は、作成の題で「次にやること」へ回す", async () => {
    await renderIndex(indexWithEngine());
    createAiProfileDirs.mockResolvedValue({ success: false, error: { code: "not_found" } });

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(badgeText()).toBe("エラー"));
    expect(nextTitle()).toBe("フォルダを作成できませんでした");
    expect(createError()).toBe("");
    expect(notify).not.toHaveBeenCalled();
  });

  /**
   * 名前は悪くないので、打ち直させない。同じ名前のフォルダが在る、AI ルートが消えた、などで落ちる。
   * 消すと、フォルダを作り直せる状態に戻した後で名前を打ち直すことになる
   */
  test("名前では直せない失敗でも、打った名前は残す", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力") as HTMLInputElement;
    createAiProfileDirs.mockResolvedValue({ success: false, error: { code: "already_exists" } });

    fireEvent.change(input, { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(badgeText()).toBe("エラー"));
    expect(input.value).toBe("Suisho");
    // 直す場所ではないので、欄へ運ばない
    expect(document.activeElement).not.toBe(input);
  });

  test("作れたらそのルートを読み直す", async () => {
    await renderIndex(indexWithEngine());
    scanAiRoot.mockClear();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith(AI_ROOT));
  });
});

describe("エンジンのフォルダの場所", () => {
  /**
   * 前後の空白は走査と作成でだけ落ちる。`copyText` へ寄せたときに、同じ値を渡す呼び出し側で
   * 空白を落として別のパスにした退行があったので、呼び出し側ごとの値を固定する
   */
  test("走査は空白を落とした値で、開くとコピーは表示のままの値で渡す", async () => {
    const root = ` ${AI_ROOT} `;
    aiRootValue.current = root;
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    await renderIndex(index(true));
    expect(scanAiRoot).toHaveBeenCalledWith(AI_ROOT);

    const main = within(screen.getByRole("region", { name: FOLDER }));
    fireEvent.click(main.getByRole("button", { name: "開く" }));
    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(root));

    fireEvent.click(main.getByRole("button", { name: "コピー" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(root));
  });

  test("どの経路でも写せなければ、通知に出す", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error("no"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    await renderIndex(index(true));
    const main = within(screen.getByRole("region", { name: FOLDER }));
    fireEvent.click(main.getByRole("button", { name: "コピー" }));

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ title: "パスをコピーできませんでした" }),
      ),
    );
  });

  test("ルートが無ければ開くとコピーは押せない", () => {
    aiRootValue.current = "";
    render(<EngineFolderSections />);
    const main = within(screen.getByRole("region", { name: FOLDER }));

    expect((main.getByRole("button", { name: "開く" }) as HTMLButtonElement).disabled).toBe(true);
    expect((main.getByRole("button", { name: "コピー" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("開けなかったフォルダの名前を題に出し、鍵はパスごとに分ける", async () => {
    revealInFileManager.mockResolvedValue({ success: false, error: "no" });
    await renderIndex(index(true));
    const main = within(screen.getByRole("region", { name: FOLDER }));

    fireEvent.click(main.getByRole("button", { name: "開く" }));
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));

    expect(notify.mock.calls[0][0]).toMatchObject({
      title: "エンジンのフォルダを開けませんでした",
      dedupeKey: `reveal:${AI_ROOT}`,
    });
  });

  test("engines/ の作成が落ちても、読めていた engines/ の扱いを残す", async () => {
    await renderIndex(index(false));
    ensureEnginesDir.mockRejectedValue(new Error("作れません"));

    fireEvent.click(next().getByRole("button", { name: "engines/ を作成" }));

    await waitFor(() => expect(badgeText()).toBe("エラー"));
    // 読めていた「無い」を残すので、場所の行の作成は押せるまま
    expect(screen.getByRole("button", { name: "engines/ を作成" })).toBeTruthy();
    expect(foundText()).toBe("エンジン 0件・評価関数と定跡のフォルダ 0件");
  });
});

describe("エンジンのフォルダの文面", () => {
  // AC-T11
  test("ガイドを開くと、公式サイトのエンジンのガイドを開く", async () => {
    await renderIndex(index(true));

    expect(screen.getByText("置き方の手順は、公式サイトのガイドで説明しています。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ガイドを開く" }));

    await waitFor(() => expect(openOfficialSite).toHaveBeenCalledWith("engineRegister"));
  });

  // AC-T13、AC-T14
  test("どの状態でも、今の表と手順書と古い語を出さない", async () => {
    const states: (() => Promise<void>)[] = [
      async () => {
        aiRootValue.current = "";
        render(<EngineFolderSections />);
      },
      () => renderIndex(index(false)),
      () => renderIndex(index(true)),
      () => renderIndex(indexWithEngine()),
      () => renderIndex(indexWithFolder("Suisho", { evalFiles: 0 })),
      async () => {
        await renderIndex(indexWithFolder("Suisho"));
        toggleFold(FOLDER);
        toggleFold(RULES);
      },
      async () => {
        scanAiRoot.mockRejectedValue("読めません");
        render(<EngineFolderSections />);
        await waitFor(() => expect(badgeText()).toBe("エラー"));
      },
    ];
    for (const show of states) {
      cleanup();
      aiRootValue.current = AI_ROOT;
      await show();
      const text = document.body.textContent ?? "";
      const labels = [...document.querySelectorAll("[aria-label], [placeholder], [title]")]
        .map((el) =>
          ["aria-label", "placeholder", "title"].map((name) => el.getAttribute(name)).join(" "),
        )
        .join(" ");
      for (const old of ["AI ライブラリ", "AI フォルダ", "AI 名", "検出されたAI"]) {
        expect(text + labels).not.toContain(old);
      }
      for (const removed of ["現在の状態", "セットアップ手順", "詳しい手順", "診断中"]) {
        expect(text).not.toContain(removed);
      }
    }
  });

  /** プリセットの名前は編集画面で自由に付ける。フォルダが決めるのは使う評価関数と定跡 */
  test("フォルダ名がプリセットの名前になるとは言わない", async () => {
    await renderIndex(indexWithEngine());

    expect(screen.queryByText(/プリセット名/)).toBeNull();
  });
});
