import type { EngineFilesContents } from "@/features/settings/lib/engineFilesContents";
import type { ScanState } from "@/features/settings/lib/engineRootScan";

export type FolderBadge = { tone: "warn" | "danger"; text: string };

/** 節の見出しの右に表示する語を返す。読み込み中と、問題がない場合は `null` を返す。 */
export function folderBadge(
  hasRoot: boolean,
  scan: ScanState,
  warningCount: number,
): FolderBadge | null {
  if (scan.status === "error") return { tone: "danger", text: "エラー" };
  if (!hasRoot) return { tone: "warn", text: "未設定" };
  if (scan.status === "ready" && warningCount > 0) return { tone: "warn", text: "注意あり" };
  return null;
}

/** フォルダの場所の下に表示する、見つかったものの行を返す。 */
export function foundLines(
  scan: ScanState,
  { indexed, engineNames, profiles }: EngineFilesContents,
): string[] {
  if (scan.status === "idle" || scan.status === "loading") return ["読み込み中…"];
  if (!indexed) return [];
  return [`エンジン ${engineNames.length}件`, `評価関数と定跡のフォルダ ${profiles.length}件`];
}
