import { describe, expect, test } from "vitest";
import {
  MAX_KEPT_SAVE_DIRS,
  readRecentSaveDirs,
  readRememberedSaveDir,
  rememberSaveDir,
} from "@/entities/app-config/lib/saveDirs";

describe("最近使った場所", () => {
  test("新しいものが先頭に来る。ワークスペース自身（空の綴り）も1つの場所", () => {
    expect(rememberSaveDir(["研究"], "")).toEqual(["", "研究"]);
  });

  test("同じ場所は重ねず、先頭へ持ち上げる", () => {
    expect(rememberSaveDir(["研究", "対局", "プロ"], "対局")).toEqual(["対局", "研究", "プロ"]);
  });

  test("10件までしか持たない", () => {
    const many = Array.from({ length: 12 }, (_, at) => `f${at}`);
    expect(MAX_KEPT_SAVE_DIRS).toBe(10);
    expect(rememberSaveDir(many, "new")).toEqual(["new", ...many.slice(0, 9)]);
    expect(readRecentSaveDirs(many)).toHaveLength(10);
  });

  test("ワークスペースの外を指す綴りと、区切りの違う綴りは読まない", () => {
    expect(
      readRecentSaveDirs([
        "/Users/me/kifu",
        "C:\\kifu",
        "C:/kifu",
        "研究/../..",
        "./研究",
        "研究\\角換わり",
        "研究/",
        "研究//角換わり",
        "研究/角換わり",
        "研究/角換わり",
      ]),
    ).toEqual(["研究/角換わり"]);
  });

  test("配列でない設定と、文字列でない要素は読まない", () => {
    expect(readRecentSaveDirs("a" as unknown as string[])).toEqual([]);
    expect(rememberSaveDir({} as unknown as string[], "a")).toEqual(["a"]);
    expect(readRecentSaveDirs([1, "a"] as unknown as string[])).toEqual(["a"]);
  });

  test("設定に無ければ空", () => {
    expect(readRecentSaveDirs(undefined)).toEqual([]);
    expect(rememberSaveDir(null, "研究")).toEqual(["研究"]);
  });
});

describe("前回この欄で作った場所", () => {
  test("相対パスならそのまま、読めない綴りは記憶が無いものとして扱う", () => {
    expect(readRememberedSaveDir("研究/角換わり")).toBe("研究/角換わり");
    expect(readRememberedSaveDir("")).toBe("");
    expect(readRememberedSaveDir("../外")).toBeNull();
    expect(readRememberedSaveDir(null)).toBeNull();
    expect(readRememberedSaveDir(undefined)).toBeNull();
  });
});
