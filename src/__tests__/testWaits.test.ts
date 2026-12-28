import { describeOwnedSpellings } from "@/__tests__/ownedSpelling";

const RULES = [
  {
    name: "shortenWaits の綴り",
    pattern: /\bshortenWaits\b/,
    owners: ["src/entities/analysis/model/waits.ts"],
  },
] as const;

describeOwnedSpellings(RULES);
