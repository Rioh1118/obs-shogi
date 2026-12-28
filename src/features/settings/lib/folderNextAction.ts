import { canCreateEnginesDir, canListEnginesDir } from "@/entities/engine-files/lib/enginesDir";
import type { EngineFilesContents } from "@/features/settings/lib/engineFilesContents";
import type {
  ScanFailure,
  ScanFailureKind,
  ScanState,
} from "@/features/settings/lib/engineRootScan";
import { hasSetupTodo } from "@/features/settings/lib/setupSteps";

export type FolderAction =
  | "selectRoot"
  | "rescan"
  | "createEnginesDir"
  | "openEngineRoot"
  | "openEnginesDir"
  | "revealNameInput";

type ActionButton = { label: string; action: FolderAction };

export type FolderNextAction = {
  title: string;
  desc: string;
  primary: ActionButton;
  secondary?: ActionButton;
  /** 操作の失敗を示すかどうか。`false` の場合は、準備の手順の案内である */
  failure: boolean;
};

type Input = { hasRoot: boolean; scan: ScanState; contents: EngineFilesContents };

const RESCAN: ActionButton = { label: "もう一度読み込む", action: "rescan" };
const SELECT: ActionButton = { label: "選択…", action: "selectRoot" };

const FAILURE: Record<
  ScanFailureKind,
  {
    title: string;
    desc: (reason: string) => string;
    primary: ActionButton;
    secondary?: ActionButton;
  }
> = {
  read: {
    title: "エンジンのフォルダを読み込めませんでした",
    desc: (reason) =>
      `フォルダがあるか（外付けならつながっているか）を確認して、「もう一度読み込む」を押してください（${reason}）`,
    primary: RESCAN,
    secondary: SELECT,
  },
  select: {
    title: "エンジンのフォルダを選択できませんでした",
    desc: (reason) => `もう一度選択してください（${reason}）`,
    primary: SELECT,
  },
  create: {
    title: "フォルダを作成できませんでした",
    desc: (reason) =>
      `「もう一度読み込む」でフォルダの状態を読み直してから、もう一度作成してください（${reason}）`,
    primary: RESCAN,
  },
};

function failureAction({ kind, reason }: ScanFailure): FolderNextAction {
  const { title, desc, primary, secondary } = FAILURE[kind];
  return { title, desc: desc(reason), primary, secondary, failure: true };
}

/** エンジンのフォルダの準備で、利用者が次に実行する操作を返す。読み込み中と、準備が完了している場合は `null` を返す。 */
export function folderNextAction({ hasRoot, scan, contents }: Input): FolderNextAction | null {
  const { enginesDir, engineNames, profiles } = contents;

  if (scan.status === "error") return failureAction(scan.failure);
  if (!hasRoot) {
    return {
      title: "エンジンのフォルダを選択してください",
      desc: "エンジン・評価関数・定跡を置くフォルダを1つ選択してください。新しく作成した空のフォルダから始めます。",
      primary: { label: "フォルダを選択…", action: "selectRoot" },
      failure: false,
    };
  }
  if (scan.status === "idle" || scan.status === "loading") return null;

  if (!canListEnginesDir(enginesDir)) {
    if (enginesDir === "other") {
      return {
        title: "engines がフォルダではありません",
        desc: "同じ名前のファイル（またはリンク）があります。削除するか、フォルダに置き換えてください。",
        primary: { label: "engines/ を開く", action: "openEnginesDir" },
        secondary: RESCAN,
        failure: false,
      };
    }
    if (canCreateEnginesDir(enginesDir)) {
      return {
        title: "engines/ フォルダを作成してください",
        desc: "エンジン実行ファイルをまとめる engines/ フォルダをボタンひとつで作成できます。",
        primary: { label: "engines/ を作成", action: "createEnginesDir" },
        secondary: { label: "エンジンのフォルダを開く", action: "openEngineRoot" },
        failure: false,
      };
    }
    return {
      title: "エンジンのフォルダを読み込めていません",
      desc: "もう一度読み込むと、いま何が在るかを読み直します。",
      primary: RESCAN,
      secondary: SELECT,
      failure: false,
    };
  }
  if (engineNames.length === 0) {
    return {
      title: "エンジン実行ファイルを置いてください",
      desc: "engines/ の場所を表示します。その中に YaneuraOu などの実行ファイルを置いてから、もう一度読み込んでください。",
      primary: { label: "engines/ を開く", action: "openEnginesDir" },
      secondary: RESCAN,
      failure: false,
    };
  }
  if (profiles.length === 0) {
    return {
      title: "評価関数と定跡のフォルダを作成してください",
      desc: "名前を入力して作成すると、中に eval/ と book/ も作成します。",
      primary: { label: "名前を入力", action: "revealNameInput" },
      failure: false,
    };
  }
  const missingEval = profiles.find((p) => !p.hasEval);
  if (missingEval) {
    return {
      title: `「${missingEval.name}」に評価関数を置いてください`,
      desc: `エンジンのフォルダの場所を表示します。その中の ${missingEval.name}/eval/ に nn.bin などを置いてから、もう一度読み込んでください。`,
      primary: { label: "エンジンのフォルダを開く", action: "openEngineRoot" },
      secondary: RESCAN,
      failure: false,
    };
  }
  return null;
}

/** 案内のボタンに、走査をやり直す操作が含まれるかどうかを返す。 */
export function offersRescan(next: FolderNextAction | null): boolean {
  return next?.primary.action === "rescan" || next?.secondary?.action === "rescan";
}

export type FolderFoldsOpen = { folder: boolean; create: boolean; rules: boolean };

/** 最初の読み込みの結果から、開いた状態で表示する節を返す。設定または走査の読み込みが完了していない場合は `null` を返す。 */
export function foldsAtFirstRead({
  configLoaded,
  hasRoot,
  scan,
  contents,
}: Input & { configLoaded: boolean }): FolderFoldsOpen | null {
  if (!configLoaded) return null;
  if (hasRoot && (scan.status === "idle" || scan.status === "loading")) return null;

  const todo = hasSetupTodo({
    hasRoot,
    enginesDir: contents.enginesDir,
    engineCount: contents.engineNames.length,
    folderCount: contents.profiles.length,
  });
  const failed = scan.status === "error";
  return {
    folder: todo || failed || contents.warnings.length > 0,
    create: contents.profiles.length === 0,
    rules: todo,
  };
}
