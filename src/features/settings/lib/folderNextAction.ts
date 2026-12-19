import { canCreateEnginesDir, canListEnginesDir } from "@/entities/ai-library/lib/enginesDir";
import type { AiLibraryContents } from "@/features/settings/lib/aiLibraryContents";
import type { ScanFailure, ScanFailureKind, ScanState } from "@/features/settings/lib/aiRootScan";
import { hasSetupTodo } from "@/features/settings/lib/setupSteps";

/** 「次にやること」で押せる操作。手続きへは画面の部品が結ぶ */
export type FolderAction =
  | "selectRoot"
  | "rescan"
  | "createEnginesDir"
  | "openAiRoot"
  | "openEnginesDir"
  | "revealNameInput";

type ActionButton = { label: string; action: FolderAction };

export type FolderNextAction = {
  title: string;
  desc: string;
  primary: ActionButton;
  secondary?: ActionButton;
  /** 失敗を伝えている。画面は読み上げる */
  failure: boolean;
};

type Input = { hasRoot: boolean; scan: ScanState; contents: AiLibraryContents };

const RESCAN: ActionButton = { label: "もう一度読み込む", action: "rescan" };
const SELECT: ActionButton = { label: "選択…", action: "selectRoot" };

/**
 * 失敗の種類ごとの題と押すもの。理由は文の末尾に1回だけ添える。
 *
 * 種類は失敗を受けた操作で決まる。作成の失敗に「読み込めませんでした」と付けると、読めているのに嘘になる。
 */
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

/**
 * 次にやることを1つだけ決める。読んでいる間と、全部そろったら `null`（何も言わない）。
 *
 * アプリの外での作業を指示するときは、読み直しのボタンを必ず置く。無いと、作業を終えて戻った人に
 * 古い画面が出て、消えたパスへの「開く」しか押せない。
 */
export function folderNextAction({ hasRoot, scan, contents }: Input): FolderNextAction | null {
  const { enginesDir, engineNames, profiles } = contents;

  // 失敗を未設定より先に見る。フォルダを選んでいない人が「選択…」を押して落ちたとき、
  // 未設定の案内を出し続けると、失敗も理由も画面から消える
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

  // 状態を名前で並べず `canListEnginesDir` で受ける。並べると、`EnginesDir` に状態が増えたときに
  // 読めていないまま下の「エンジンを置いてください」へ落ちる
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
        secondary: { label: "エンジンのフォルダを開く", action: "openAiRoot" },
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
      primary: { label: "エンジンのフォルダを開く", action: "openAiRoot" },
      secondary: RESCAN,
      failure: false,
    };
  }
  return null;
}

/** 「次にやること」が「もう一度読み込む」を出しているか。出ている間、見つかったものの行は同じボタンを出さない */
export function offersRescan(next: FolderNextAction | null): boolean {
  return next?.primary.action === "rescan" || next?.secondary?.action === "rescan";
}

/** 3つの閉じられる節の開閉 */
export type FolderFoldsOpen = { folder: boolean; create: boolean; rules: boolean };

/**
 * 最初に読み終えたときの開閉。まだ読み終えていなければ `null`。
 *
 * 読んでいる途中の中身で決めると、読み終えた瞬間に節が開いたり閉じたりする。
 *
 * - エンジンのフォルダ: やり残し・失敗・検出された問題のどれかがあれば開く。うまくいっている人には1行だけを見せ、
 *   プリセットの一覧を押し下げない（利用者、2026-12-06）
 * - 作成: 評価関数と定跡のフォルダが0件なら開く
 * - フォルダの決まり: やり残しがあれば開く
 */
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
