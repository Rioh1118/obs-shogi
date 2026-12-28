import { describe, expect, test } from "vitest";

import type { EngineCandidate, ProfileCandidate } from "@/shared/api/wire.gen";
import type { EnginePreset } from "@/entities/engine-presets";
import { autofillPreset } from "@/features/settings/lib/autofillPreset";

const PRESET: EnginePreset = {
  id: "p1" as EnginePreset["id"],
  label: "テスト",
  profileName: "",
  enginePath: "",
  evalFilePath: "",
  bookEnabled: false,
  bookFilePath: null,
  options: {},
};

const ENGINE: EngineCandidate = {
  entry: "YaneuraOu",
  path: "/ai/engines/YaneuraOu",
  kind: "file",
  launchability: "ready",
};

const PROFILE: ProfileCandidate = {
  name: "Suisho",
  path: "/ai/Suisho",
  has_eval_dir: true,
  has_book_dir: true,
  eval_files: [{ entry: "nn.bin", path: "/ai/Suisho/eval/nn.bin", kind: "file" }],
  eval_options: [],
  eval_options_outside_eval: false,
  book_files: [{ entry: "user_book1.db", path: "/ai/Suisho/book/user_book1.db", kind: "file" }],
};

const NOTHING = { profiles: [], engines: [] };
const CANDIDATES = { profiles: [PROFILE], engines: [ENGINE] };

describe("autofillPreset", () => {
  test("候補が1つも無ければ、同じ参照を返す", () => {
    expect(autofillPreset(PRESET, NOTHING)).toBe(PRESET);
  });

  test("欄が全部埋まっていれば、候補があっても同じ参照を返す", () => {
    const filled: EnginePreset = {
      ...PRESET,
      profileName: "Suisho",
      enginePath: ENGINE.path,
      evalFilePath: PROFILE.eval_files[0].path,
    };

    expect(
      autofillPreset(filled, {
        profiles: [PROFILE],
        engines: [ENGINE],
      }),
    ).toBe(filled);
  });

  test("2回続けて呼ぶと、2回目は同じ参照を返す", () => {
    const candidates = { profiles: [PROFILE], engines: [ENGINE] };
    const once = autofillPreset(PRESET, candidates);

    expect(once).not.toBe(PRESET);
    expect(autofillPreset(once, candidates)).toBe(once);
  });

  test("空の欄だけを埋める", () => {
    const next = autofillPreset(PRESET, {
      profiles: [PROFILE],
      engines: [ENGINE],
    });

    expect(next.profileName).toBe("Suisho");
    expect(next.enginePath).toBe(ENGINE.path);
    expect(next.evalFilePath).toBe(PROFILE.eval_files[0].path);
    expect(next.bookFilePath).toBeNull();
  });

  test("AI名だけが空なら、AI名だけ埋まる", () => {
    const cur: EnginePreset = {
      ...PRESET,
      enginePath: ENGINE.path,
      evalFilePath: PROFILE.eval_files[0].path,
    };

    expect(autofillPreset(cur, CANDIDATES).profileName).toBe("Suisho");
  });

  test("エンジンだけが空なら、エンジンだけ埋まる", () => {
    const cur: EnginePreset = {
      ...PRESET,
      profileName: "Suisho",
      evalFilePath: PROFILE.eval_files[0].path,
    };

    expect(autofillPreset(cur, CANDIDATES).enginePath).toBe(ENGINE.path);
  });

  test("評価関数だけが空なら、評価関数だけ埋まる", () => {
    const cur: EnginePreset = { ...PRESET, profileName: "Suisho", enginePath: ENGINE.path };

    expect(autofillPreset(cur, CANDIDATES).evalFilePath).toBe(PROFILE.eval_files[0].path);
  });

  test("定跡だけが空なら、定跡だけ埋まる", () => {
    const cur: EnginePreset = {
      ...PRESET,
      profileName: "Suisho",
      enginePath: ENGINE.path,
      evalFilePath: PROFILE.eval_files[0].path,
      bookEnabled: true,
    };

    expect(autofillPreset(cur, CANDIDATES).bookFilePath).toBe(PROFILE.book_files[0].path);
  });

  test("すでに入っている値は上書きしない", () => {
    const chosen: EnginePreset = { ...PRESET, profileName: "手で選んだ名前" };
    const next = autofillPreset(chosen, {
      profiles: [PROFILE],
      engines: [ENGINE],
    });

    expect(next.profileName).toBe("手で選んだ名前");
  });

  test("定跡を使うなら、既定の .db を入れる", () => {
    const next = autofillPreset(
      { ...PRESET, bookEnabled: true },
      { profiles: [PROFILE], engines: [ENGINE] },
    );

    expect(next.bookFilePath).toBe(PROFILE.book_files[0].path);
  });

  test("定跡を使わないとき、補完は定跡のパスに触らない", () => {
    const cur = { ...PRESET, bookEnabled: false, bookFilePath: "/ai/Suisho/book/x.db" };
    const next = autofillPreset(cur, NOTHING);

    expect(next.bookFilePath).toBe("/ai/Suisho/book/x.db");
  });

  test("エンジンは、選べる候補がちょうど1つのときだけ埋める", () => {
    const other: EngineCandidate = { ...ENGINE, entry: "gikou", path: "/ai/engines/gikou" };
    const windows: EngineCandidate = {
      ...ENGINE,
      entry: "YaneuraOu.exe",
      path: "/ai/engines/YaneuraOu.exe",
      launchability: "wrongPlatform",
    };
    const cur: EnginePreset = { ...PRESET, profileName: "Suisho" };

    expect(autofillPreset(cur, { profiles: [PROFILE], engines: [ENGINE, other] }).enginePath).toBe(
      "",
    );
    expect(
      autofillPreset(cur, { profiles: [PROFILE], engines: [windows, ENGINE] }).enginePath,
    ).toBe(ENGINE.path);
  });
});
