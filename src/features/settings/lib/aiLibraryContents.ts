import type { AiRootIndex, ProfileCandidate } from "@/entities/ai-library/api/aiLibrary";
import { isEngineForThisMachine } from "@/entities/ai-library/lib/engineCandidate";
import {
  canListEnginesDir,
  classifyEnginesDir,
  type EnginesDir,
} from "@/entities/ai-library/lib/enginesDir";

type AiFolderSummary = {
  name: string;
  path: string;
  hasEval: boolean;
  hasBook: boolean;
  evalOptionsOutsideEval: boolean;
};

/** エンジンのフォルダの内容を、設定の画面に表示する形にした値 */
export type AiLibraryContents = {
  /** フォルダを読み込んだかどうか。`false` の場合、他の項目は空の値である */
  indexed: boolean;
  enginesDir: EnginesDir;
  /** `engines/` の絶対パス。読み込んでいない場合は空文字列 */
  enginesDirPath: string;
  /** この PC で起動できる見込みがあるエンジンの、ファイルの名前 */
  engineNames: string[];
  profiles: AiFolderSummary[];
  /** 利用者が配置を修正する必要がある問題の文 */
  warnings: string[];
};

const ENGINES_DIR_WARNING: Record<EnginesDir, string | null> = {
  unknown: null,
  dir: null,
  missing: "engines/ が見つかりません。『engines/ を作成』で生成できます。",
  other: "engines がフォルダではありません。同じ名前のものを削除してください。",
};

function summarizeFolder(profile: ProfileCandidate): AiFolderSummary {
  return {
    name: profile.name,
    path: profile.path,
    hasEval: profile.has_eval_dir && profile.eval_files.length > 0,
    hasBook: profile.has_book_dir && profile.book_files.length > 0,
    evalOptionsOutsideEval: profile.eval_options_outside_eval,
  };
}

function warningsOf(enginesDir: EnginesDir, engineCount: number, profiles: AiFolderSummary[]) {
  const warnings: string[] = [];
  const enginesWarning = ENGINES_DIR_WARNING[enginesDir];
  if (enginesWarning) warnings.push(enginesWarning);

  if (canListEnginesDir(enginesDir) && engineCount === 0) {
    warnings.push("エンジン実行ファイルが未検出です。engines/ 配下に置いてください。");
  }
  for (const { name, hasEval, evalOptionsOutsideEval } of profiles) {
    if (!hasEval) {
      warnings.push(
        `「${name}」: 評価関数が未検出です（${name}/eval/ に nn.bin などを置いてください）。`,
      );
    }
    if (evalOptionsOutsideEval) {
      warnings.push(
        `「${name}」: eval_options.txt が eval/ の外にあります。eval/ の中に置かないとエンジンに読まれません。`,
      );
    }
  }
  return warnings;
}

/** 走査の結果を、設定の画面に表示する形に変換する。`null` は、読み込んでいないことを示す。 */
export function readContents(index: AiRootIndex | null): AiLibraryContents {
  if (!index) {
    return {
      indexed: false,
      enginesDir: "unknown",
      enginesDirPath: "",
      engineNames: [],
      profiles: [],
      warnings: [],
    };
  }

  const enginesDir = classifyEnginesDir(index.engines_dir);
  const engineNames = index.engines.filter(isEngineForThisMachine).map((engine) => engine.entry);
  const profiles = index.profiles.map(summarizeFolder);
  return {
    indexed: true,
    enginesDir,
    enginesDirPath: index.engines_dir.path,
    engineNames,
    profiles,
    warnings: warningsOf(enginesDir, engineNames.length, profiles),
  };
}
