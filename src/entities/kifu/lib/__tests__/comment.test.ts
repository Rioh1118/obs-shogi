import { describe, expect, test } from "vitest";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import type { CursorPath } from "@/entities/kifu/model/cursor";
import {
  editorTextToLines,
  getCommentsByCursor,
  linesToEditorText,
  setCommentsByCursorInKifu,
} from "@/entities/kifu/lib/comment";
import { withRealMoves } from "@/entities/kifu/lib/__tests__/fixtures";

const mv = (tag: string, forks?: JKFMove[][]): JKFMove =>
  forks ? { comments: [tag], forks } : { comments: [tag] };

/**
 * 本譜3手。te=2 に2手の変化がぶら下がり、その変化の te=3 にさらに変化がある。
 *
 * 入れ子にしてあるのは、変化に入るたび手数の原点が動くことを見るため。
 * "g3" は絶対手数3で、自分の線（te=3 で降りた変化）の中では添字0（`startTe` が3）。
 * 外側の変化で添字1 にいる "f3" と絶対手数が同じで、取り違えると
 * 同じ絶対手数の別の手に書き込む。
 */
function kifu(): JKFData {
  return {
    header: {},
    moves: withRealMoves([
      mv("root"),
      mv("t1"),
      mv("t2", [[mv("f2"), mv("f3", [[mv("g3")]])]]),
      mv("t3"),
    ]),
  };
}

const at = (tesuu: number, forkPointers: CursorPath["forkPointers"] = []): CursorPath => ({
  tesuu,
  forkPointers,
});

describe("getCommentsByCursor", () => {
  test("本譜の手", () => {
    expect(getCommentsByCursor(kifu(), at(2))).toEqual(["t2"]);
  });

  test("開始局面", () => {
    expect(getCommentsByCursor(kifu(), at(0))).toEqual(["root"]);
  });

  test("変化に入った手そのもの", () => {
    // te=2 の分岐を選んだ状態で te=2 を見る。本譜の "t2" ではなく変化の "f2"。
    expect(getCommentsByCursor(kifu(), at(2, [{ te: 2, forkIndex: 0 }]))).toEqual(["f2"]);
  });

  test("変化の中を1手進んだ手", () => {
    expect(getCommentsByCursor(kifu(), at(3, [{ te: 2, forkIndex: 0 }]))).toEqual(["f3"]);
  });

  test("入れ子の変化に入った手", () => {
    const cursor = at(3, [
      { te: 2, forkIndex: 0 },
      { te: 3, forkIndex: 0 },
    ]);
    expect(getCommentsByCursor(kifu(), cursor)).toEqual(["g3"]);
  });

  test("tesuu より先の計画は当たる手を変えない", () => {
    // te=2 の変化を「これから選ぶ」計画として持ったまま te=1 を見ている。
    expect(getCommentsByCursor(kifu(), at(1, [{ te: 2, forkIndex: 0 }]))).toEqual(["t1"]);
  });

  test("実在しない変化を指すカーソルは空", () => {
    expect(getCommentsByCursor(kifu(), at(2, [{ te: 2, forkIndex: 9 }]))).toEqual([]);
  });

  test("線の末尾より先を指すカーソルは空", () => {
    expect(getCommentsByCursor(kifu(), at(9))).toEqual([]);
  });

  test("cursor が無ければ空", () => {
    expect(getCommentsByCursor(kifu(), null)).toEqual([]);
  });
});

describe("setCommentsByCursorInKifu", () => {
  test("変化の中の手に書く", () => {
    const jkf = kifu();
    const res = setCommentsByCursorInKifu(jkf, at(3, [{ te: 2, forkIndex: 0 }]), ["書いた"]);

    expect(res).toEqual({ ok: true, changed: true });
    expect(jkf.moves[2].forks![0][1].comments).toEqual(["書いた"]);
    // 同じ絶対手数の本譜側は巻き添えにしない
    expect(jkf.moves[3].comments).toEqual(["t3"]);
  });

  test("入れ子の変化の手に書く", () => {
    const jkf = kifu();
    const cursor = at(3, [
      { te: 2, forkIndex: 0 },
      { te: 3, forkIndex: 0 },
    ]);
    const res = setCommentsByCursorInKifu(jkf, cursor, ["書いた"]);

    expect(res).toEqual({ ok: true, changed: true });
    expect(jkf.moves[2].forks![0][1].forks![0][0].comments).toEqual(["書いた"]);
  });

  test("解決できないカーソルには書かない", () => {
    const jkf = kifu();
    const res = setCommentsByCursorInKifu(jkf, at(2, [{ te: 2, forkIndex: 9 }]), ["書いた"]);

    expect(res).toEqual({ ok: false, changed: false });
    expect(jkf).toEqual(kifu());
  });

  test("同じ本文なら changed は false", () => {
    const jkf = kifu();
    expect(setCommentsByCursorInKifu(jkf, at(2), ["t2"])).toEqual({ ok: true, changed: false });
  });

  test("空にすると comments ごと消す", () => {
    const jkf = kifu();
    expect(setCommentsByCursorInKifu(jkf, at(2), [])).toEqual({ ok: true, changed: true });
    expect(jkf.moves[2].comments).toBeUndefined();
  });

  test("1要素に混ざった改行は行に分ける", () => {
    const jkf = kifu();
    setCommentsByCursorInKifu(jkf, at(2), ["1行目\n2行目"]);
    expect(jkf.moves[2].comments).toEqual(["1行目", "2行目"]);
  });
});

describe("editorTextToLines", () => {
  test("改行で行に分け、CRLF と CR も LF として扱う", () => {
    expect(editorTextToLines("a\nb\r\nc\rd")).toEqual(["a", "b", "c", "d"]);
  });

  test("末尾の空の行は落とし、途中の空の行は残す", () => {
    expect(editorTextToLines("a\n\nb\n\n")).toEqual(["a", "", "b"]);
  });

  test("空の本文は行が無い", () => {
    expect(editorTextToLines("")).toEqual([]);
  });
});

describe("linesToEditorText", () => {
  test("行を改行でつなぎ、editorTextToLines で同じ行に戻る", () => {
    const lines = ["a", "", "b"];
    expect(linesToEditorText(lines)).toBe("a\n\nb");
    expect(editorTextToLines(linesToEditorText(lines))).toEqual(lines);
  });
});
