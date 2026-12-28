import type { EngineCandidate } from "@/entities/ai-library/api/aiLibrary";

/**
 * 候補を、この PC で使用できるエンジンとして数える場合に真を返す。利用者が許可または権限の変更で
 * 起動できるようにできる候補（`notExecutable`、`quarantined`）も、真である。
 */
export function isEngineForThisMachine(candidate: EngineCandidate): boolean {
  return candidate.launchability !== "wrongPlatform" && candidate.launchability !== "unreadable";
}
