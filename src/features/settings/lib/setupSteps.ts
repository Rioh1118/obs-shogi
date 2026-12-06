import { canListEnginesDir, type EnginesDir } from "@/entities/ai-library/lib/enginesDir";

type SetupProgress = {
  hasRoot: boolean;
  enginesDir: EnginesDir;
  engineCount: number;
  folderCount: number;
};

/**
 * 置き方にやり残しがあるか。フォルダを選んでいない、`engines/` を使えない、エンジンが0件、
 * 評価関数と定跡のフォルダが0件、のどれか。
 *
 * 評価関数の無いフォルダと定跡はここに入れない。前者は「検出された問題」が言い、後者は任意。
 */
export function hasSetupTodo({ hasRoot, enginesDir, engineCount, folderCount }: SetupProgress) {
  return !hasRoot || !canListEnginesDir(enginesDir) || engineCount === 0 || folderCount === 0;
}
