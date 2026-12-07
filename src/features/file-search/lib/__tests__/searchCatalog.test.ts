import { describe, expect, it } from "vitest";
import type { GameInfo } from "@/entities/kifu-headers";
import { fuzzyMatch } from "../fuzzy";
import { normalizeForSearch } from "../normalize";
import { catalogEntryOf, searchCatalog, termsOf } from "../searchCatalog";

const info = (over: Partial<GameInfo>): GameInfo => ({
  sente: null,
  gote: null,
  event: null,
  date: null,
  openings: [],
  timeLimit: null,
  site: null,
  tags: [],
  ...over,
});

describe("normalizeForSearch", () => {
  it("全角と半角、カタカナとひらがな、長音記号と波の記号、大文字と小文字を揃える", () => {
    expect(normalizeForSearch("Ｃ級２組").text).toBe(normalizeForSearch("c級2組").text);
    expect(normalizeForSearch("お～いお茶").text).toBe(normalizeForSearch("おーいお茶").text);
    expect(normalizeForSearch("ウォーズ").text).toBe(normalizeForSearch("うぉーず").text);
    expect(normalizeForSearch("ｳｫｰｽﾞ").text.startsWith("うぉー")).toBe(true);
  });

  it("揃えた字が元のどの字から来たかを残す", () => {
    // `㍻` は2字に開く。2字とも元の0番目を指す
    const n = normalizeForSearch("㍻X");
    expect(n.text).toBe("平成x");
    expect(n.origin).toEqual([0, 0, 1]);
  });
});

describe("fuzzyMatch", () => {
  it("飛び飛びの字にも当たり、順が違えば当たらない", () => {
    expect(fuzzyMatch("ふじい", "ふじもりいのうえ")).not.toBeNull();
    expect(fuzzyMatch("いじ", "ふじい")).toBeNull();
  });

  it("続けて当たる場所を、飛び飛びの場所より先に採る", () => {
    const hit = fuzzyMatch("藤井", "藤森_井上_藤井");
    expect(hit?.positions).toEqual([6, 7]);
  });

  it("続けて当たるほうが、飛び飛びより点が高い", () => {
    const run = fuzzyMatch("王座", "王座戦")!.score;
    const gap = fuzzyMatch("王座", "王将戦の座")!.score;
    expect(run).toBeGreaterThan(gap);
  });
});

describe("searchCatalog", () => {
  const fujiiInFolder = catalogEntryOf(
    "/ws/プロ/藤井聡太/a.kif",
    "プロ/藤井聡太/a.kif",
    info({ sente: "藤井聡太", gote: "永瀬拓矢", event: "第72期王座戦", date: "2024/09/01" }),
  );
  const ochaLong = catalogEntryOf(
    "/ws/プロ/2024/b.kif",
    "プロ/2024/b.kif",
    info({ event: "おーいお茶杯王位戦", date: "2024/07/01", sente: "甲", gote: "乙" }),
  );
  const ochaWave = catalogEntryOf(
    "/ws/プロ/2023/c.kif",
    "プロ/2023/c.kif",
    info({ event: "お～いお茶杯王位戦", date: "2023/07/01", sente: "丙", gote: "丁" }),
  );
  const unread = catalogEntryOf("/ws/研究/角換わり.kif", "研究/角換わり.kif", null);
  const all = [fujiiInFolder, ochaLong, ochaWave, unread];

  it("空白で区切った語は、全部に当たる棋譜だけを残す。語は別々の欄に当たってよい", () => {
    const { hits } = searchCatalog(all, "藤井 王座", 100);
    expect(hits.map((h) => h.entry.path)).toEqual([fujiiInFolder.path]);
    expect(hits[0].marks.get("sente")?.size).toBe(2);
    expect(hits[0].marks.get("event")?.size).toBe(2);
  });

  it("表記の揺れを、語と欄の両方で吸収する", () => {
    const { hits } = searchCatalog(all, "おーいお茶", 100);
    expect(hits.map((h) => h.entry.path).sort()).toEqual([ochaLong.path, ochaWave.path].sort());
  });

  it("同じ点なら対局日の新しい順に並べる", () => {
    const { hits } = searchCatalog(all, "王位", 100);
    expect(hits.map((h) => h.entry.path)).toEqual([ochaLong.path, ochaWave.path]);
  });

  it("ヘッダを読めていない棋譜も、名前とフォルダ名で当たる", () => {
    const { hits } = searchCatalog(all, "研究 角換", 100);
    expect(hits.map((h) => h.entry.path)).toEqual([unread.path]);
  });

  it("ファイル名にもほかの欄にも無い語でも、タグにあれば当たる（AC-M35）", () => {
    const tagged = catalogEntryOf(
      "/ws/研究/x.kif",
      "研究/x.kif",
      info({ sente: "甲", gote: "乙", tags: ["研究会", "要検討"] }),
    );
    const { hits } = searchCatalog([...all, tagged], "要検討", 100);
    expect(hits.map((h) => h.entry.path)).toEqual([tagged.path]);
    expect([...hits[0].marks.keys()]).toEqual(["tag:1"]);
  });

  it("タグもほかの欄と同じ揃え方で当てる（AC-M35）", () => {
    const tagged = catalogEntryOf(
      "/ws/x.kif",
      "x.kif",
      info({ sente: "甲", gote: "乙", tags: ["ようけんとう"] }),
    );
    expect(searchCatalog([tagged], "ケントウ", 100).total).toBe(1);
  });

  it("同じ当たり方なら、タグより戦型の欄を採る", () => {
    const both = catalogEntryOf(
      "/ws/x.kif",
      "x.kif",
      info({ openings: ["角換わり"], tags: ["角換わり"] }),
    );
    const { hits } = searchCatalog([both], "角換わり", 100);
    expect([...hits[0].marks.keys()]).toEqual(["opening:0"]);
  });

  it("フォルダ名と同じ語のタグがあっても、行に出る場所の強調を残す", () => {
    const entry = catalogEntryOf(
      "/ws/研究/a.kif",
      "研究/a.kif",
      info({ sente: "甲", gote: "乙", tags: ["研究"] }),
    );
    const { hits } = searchCatalog([entry], "研究", 100);
    expect([...hits[0].marks.keys()]).toEqual(["path"]);
  });

  it("上限を超えた分は件数だけを返す", () => {
    const { hits, total } = searchCatalog(all, "プロ", 2);
    expect(hits).toHaveLength(2);
    expect(total).toBe(3);
  });

  it("語が無ければ何も返さない。全角の空白だけも語が無い", () => {
    expect(searchCatalog(all, "　 ", 100)).toEqual({ hits: [], total: 0 });
    expect(termsOf("藤井　王座")).toEqual(["藤井", "王座"]);
  });
});
