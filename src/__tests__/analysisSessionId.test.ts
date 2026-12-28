import { describeOwnedSpellings } from "@/__tests__/ownedSpelling";

const RULES = [
  {
    name: "AnalysisSessionId への as キャスト",
    pattern: /as (?:unknown as )?AnalysisSessionId\b/,
    owners: ["src/entities/analysis/api/tauri.ts"],
  },
  {
    name: "AnalysisSessionId の綴り",
    pattern: /\bAnalysisSessionId\b/,
    owners: [
      "src/entities/analysis/api/tauri.ts",
      "src/entities/analysis/api/events.ts",
      "src/entities/analysis/model/provider.tsx",
    ],
  },
] as const;

describeOwnedSpellings(RULES);
