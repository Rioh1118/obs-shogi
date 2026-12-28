import { canListEnginesDir, type EnginesDir } from "@/entities/ai-library/lib/enginesDir";

type SetupProgress = {
  hasRoot: boolean;
  enginesDir: EnginesDir;
  engineCount: number;
  folderCount: number;
};

export function hasSetupTodo({ hasRoot, enginesDir, engineCount, folderCount }: SetupProgress) {
  return !hasRoot || !canListEnginesDir(enginesDir) || engineCount === 0 || folderCount === 0;
}
