import type { ProfileCandidate } from "@/entities/ai-library/api/aiLibrary";

/**
 * 評価関数のフォルダの `eval_options.txt` で決定される、エンジンのオプションの名前と値を返す。
 *
 * YaneuraOu は `isready` を受信した時点でこのファイルを読み込んで、`setoption` で受信した値を上書きする。
 */
export function evalOptionsFor(
  profiles: ProfileCandidate[],
  evalFilePath: string,
): ReadonlyMap<string, string> {
  const profile = profiles.find((p) => p.eval_files.some((f) => f.path === evalFilePath));
  return new Map((profile?.eval_options ?? []).map((o) => [o.name, o.value]));
}
