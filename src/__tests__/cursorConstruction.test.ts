import { describeOwnedSpellings } from "@/__tests__/ownedSpelling";

const RULES = [
  {
    name: "makeKifuCursor の綴り",
    pattern: /\bmakeKifuCursor\b/,
    owners: ["src/entities/kifu/model/cursor.ts", "src/entities/kifu/lib/playerCursor.ts"],
  },
  {
    name: "makeKifuCursor の呼び出し",
    pattern: /(?<!function\s)\bmakeKifuCursor\s*\(/,
    owners: ["src/entities/kifu/lib/playerCursor.ts"],
  },
  {
    name: "TesuuPointer への as キャスト",
    pattern: /as TesuuPointer/,
    owners: ["src/entities/kifu/model/cursor.ts"],
  },
  {
    name: "tesuuPointer への書き込み",
    pattern: /tesuuPointer\s*:/,
    owners: ["src/entities/kifu/model/cursor.ts"],
  },
  {
    name: "カーソル型への as キャスト",
    pattern: /as (?:unknown as )?(?:KifuCursor|PlannedCursor)\b/,
    owners: ["src/entities/kifu/model/cursor.ts"],
  },
] as const;

describeOwnedSpellings(RULES);
