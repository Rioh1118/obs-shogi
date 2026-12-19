import { describe, expect, it } from "vitest";
import type { GameInfo } from "@/entities/kifu-headers";
import { fuzzyMatch, fuzzyScore } from "@/features/file-search/lib/fuzzy";
import { normalizeForSearch } from "@/features/file-search/lib/normalize";
import {
  catalogEntryOf,
  searchCatalog,
  termsOf,
  type CatalogEntry,
  type SearchHit,
} from "@/features/file-search/lib/searchCatalog";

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

  // Finder で付けた名前は、濁点と半濁点が前の字から分かれた形（NFD）でディスクに残る。
  // 打つ語は合わさった形（NFC）なので、欄の側を合わせないと当たらない
  it("分かれた濁点・半濁点（NFD）を、合わさった字（NFC）と同じに揃える", () => {
    const nfd = "プロ".normalize("NFD");
    expect([...nfd]).toHaveLength(3);
    expect(normalizeForSearch(nfd).text).toBe(normalizeForSearch("プロ").text);
    expect(normalizeForSearch("ガギグ".normalize("NFD")).text).toBe("がぎぐ");
    expect(normalizeForSearch("한글".normalize("NFD")).text).toBe("한글");
  });

  it("半角の濁点も、前の字と合わせて揃える", () => {
    expect(normalizeForSearch("ｳｫｰｽﾞ").text).toBe("うぉーず");
    expect(normalizeForSearch("ﾌﾟﾛ").text).toBe("ぷろ");
  });

  it("合わさった字は、元の文字列で前の字が始まる位置を指す", () => {
    // フ(0) + 半濁点(1) + ロ(2)
    expect(normalizeForSearch("プロ".normalize("NFD")).origin).toEqual([0, 2]);
    expect(normalizeForSearch("aﾌﾟb").origin).toEqual([0, 1, 3]);
  });

  it("前の字と合わさらない結合文字は、自分の位置を指す", () => {
    // `x` に重ねたアクセントは、合わさった1字が Unicode に無い
    const n = normalizeForSearch("x\u0301y");
    expect(n.text).toBe("x\u0301y");
    expect(n.origin).toEqual([0, 1, 2]);
  });
});

/** 決まった種から同じ並びを出す乱数。テストが落ちたとき、同じ入力で再現できるように */
function seeded(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

/** 区切りの字と、同じ字の繰り返しが出やすい短い文字列。点の加点と減点の全部を通す */
function randomText(rand: () => number, max: number): string {
  const alphabet = "ab藤井_-/ .";
  const length = Math.floor(rand() * max);
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(rand() * alphabet.length)];
  return out;
}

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

describe("fuzzyScore", () => {
  it("位置を作らずに、fuzzyMatch と同じ点を出す", () => {
    const rand = seeded(1);
    for (let i = 0; i < 20000; i++) {
      const needle = randomText(rand, 4);
      const hay = randomText(rand, 14);
      expect(fuzzyScore(needle, hay), `${needle} / ${hay}`).toBe(
        fuzzyMatch(needle, hay)?.score ?? null,
      );
    }
  });
});

/** 全部に位置を組んで全部を並べ替える、素直な引き方。上位だけを持つ引き方と結果が同じかを見る */
function searchByFullSort(entries: readonly CatalogEntry[], query: string, limit: number) {
  const terms = termsOf(query);
  if (terms.length === 0) return { hits: [], total: 0 };
  const all: SearchHit[] = [];
  for (const entry of entries) {
    let score = 0;
    const marks = new Map<string, Set<number>>();
    let missed = false;
    for (const term of terms) {
      let best: { id: string; origin: number[]; score: number; positions: number[] } | null = null;
      for (const f of entry.fields) {
        const hit = fuzzyMatch(term, f.norm.text);
        if (hit && (!best || hit.score > best.score))
          best = { id: f.id, origin: f.norm.origin, ...hit };
      }
      if (!best) {
        missed = true;
        break;
      }
      score += best.score;
      const set = marks.get(best.id) ?? new Set<number>();
      for (const p of best.positions) set.add(best.origin[p]);
      marks.set(best.id, set);
    }
    if (!missed) all.push({ entry, score, marks });
  }
  const date = (h: SearchHit) => h.entry.info?.date ?? "";
  all.sort(
    (a, b) =>
      b.score - a.score ||
      (date(a) === date(b) ? 0 : date(a) < date(b) ? 1 : -1) ||
      (a.entry.relPath < b.entry.relPath ? -1 : a.entry.relPath > b.entry.relPath ? 1 : 0),
  );
  return { hits: all.slice(0, limit), total: all.length };
}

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

  it("NFD の名前の棋譜が NFC の語に当たり、分かれた濁点・半濁点ごと強調する", () => {
    const name = "プロ棋戦.kif".normalize("NFD");
    const entry = catalogEntryOf(`/ws/${name}`, name, null);

    const { hits } = searchCatalog([entry], "プロ", 100);

    expect(hits.map((h) => h.entry.path)).toEqual([entry.path]);
    // フ(0) 半濁点(1) ロ(2)。半濁点を外すと、強調の切れ目で字が割れる
    expect([...hits[0].marks.get("path")!].sort()).toEqual([0, 1, 2]);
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

  it("上位だけを持って並べても、全部を並べ替えたときと同じ棋譜・順・強調になる", () => {
    const rand = seeded(7);
    const dates = ["2024/01/01", "2023/05/05", null];
    const entries = Array.from({ length: 300 }, (_, i) => {
      const relPath = `${randomText(rand, 6)}/${i % 7}.kif`;
      return catalogEntryOf(
        `/ws/${relPath}`,
        relPath,
        rand() < 0.2
          ? null
          : info({
              sente: randomText(rand, 8),
              gote: randomText(rand, 8),
              date: dates[Math.floor(rand() * dates.length)],
              tags: rand() < 0.3 ? [randomText(rand, 5)] : [],
            }),
      );
    });
    for (let i = 0; i < 200; i++) {
      const query = `${randomText(rand, 3)} ${randomText(rand, 3)}`;
      for (const limit of [0, 1, 5, 100]) {
        const got = searchCatalog(entries, query, limit);
        const want = searchByFullSort(entries, query, limit);
        expect(got, `${query} / ${limit}`).toEqual(want);
        // `toEqual` は Map の鍵の順を見ない。強調の欄の順も同じかを見る
        const fieldOrder = (o: { hits: SearchHit[] }) => o.hits.map((h) => [...h.marks.keys()]);
        expect(fieldOrder(got), `${query} / ${limit}`).toEqual(fieldOrder(want));
      }
    }
  });
});
