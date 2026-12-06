// `CONTEXT.md` の語の表を読む。コメントの検査と docs の検査が同じ読み方を使う

/** 表の見出しの綴り。この列が無い表は語の表ではない */
const RETIRED_COLUMN = "使わない語";

/**
 * Markdown の表から「使わない語」の列を読む。
 *
 * 注記（`（…）`）が付いた語は、字面の一致では止めない。`（画面で）` は画面の中だけで止める語で、
 * 画面の語は `screenVocabulary` が別の表で見ている。`（比喩）` は1字の比喩で、同じ字を含む一般の語
 * （網羅、連鎖）を巻き込まないよう `METAPHOR` が前後の字で除いて見る。
 */
export function retiredTermsIn(markdown: string): string[] {
  const terms = new Set<string>();
  let column = -1;

  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|")) {
      column = -1;
      continue;
    }
    const cells = line.split("|").map((cell) => cell.trim());
    if (cells.includes(RETIRED_COLUMN)) {
      column = cells.indexOf(RETIRED_COLUMN);
      continue;
    }
    const cell = column >= 0 ? cells[column] : undefined;
    if (!cell || cell === "—" || /^-+$/.test(cell)) continue;
    // 1つの欄に語を「、」で並べられる。注記は語ごとに付くので、欄ごとに捨てない
    for (const term of cell.split("、").map((t) => t.trim())) {
      if (term && !term.includes("（")) terms.add(term);
    }
  }
  return [...terms].sort();
}
