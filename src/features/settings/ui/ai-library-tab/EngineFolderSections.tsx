import { flushSync } from "react-dom";
import { AlertTriangle, Copy, ExternalLink, FolderOpen, RefreshCcw, Sparkles } from "lucide-react";

import { canCreateEnginesDir, canRevealEnginesDir } from "@/entities/ai-library/lib/enginesDir";
import type { AiLibraryContents } from "@/features/settings/lib/aiLibraryContents";
import type { ScanState } from "@/features/settings/lib/aiRootScan";
import {
  folderNextAction,
  foldsAtFirstRead,
  offersRescan,
  type FolderAction,
  type FolderNextAction,
} from "@/features/settings/lib/folderNextAction";
import { useAiFolderForm } from "@/features/settings/model/useAiFolderForm";
import { useAiLibrary } from "@/features/settings/model/useAiLibrary";
import { useFolderFolds } from "@/features/settings/model/useFolderFolds";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";
import { useCopyText } from "@/shared/lib/useCopyText";
import Button from "@/shared/ui/Button/Button";
import { SField, SFold, SPath } from "@/features/settings/ui/kit";
import SettingsBadge from "@/features/settings/ui/kit/SettingsBadge";
import { AiFolderForm } from "@/features/settings/ui/ai-library-tab/AiFolderForm";
import { FolderRules } from "@/features/settings/ui/ai-library-tab/FolderRules";
import "@/features/settings/ui/ai-library-tab/EngineFolderSections.scss";

type Badge = { tone: "warn" | "danger"; text: string };

/** 題に添える1語。うまくいっている間と、読んでいる間は何も言わない */
function badgeOf(hasRoot: boolean, scan: ScanState, warningCount: number): Badge | null {
  // 失敗を未設定より先に見る（`folderNextAction` と同じ順）
  if (scan.status === "error") return { tone: "danger", text: "エラー" };
  if (!hasRoot) return { tone: "warn", text: "未設定" };
  switch (scan.status) {
    case "idle":
    case "loading":
      return null;
    case "ready":
      return warningCount > 0 ? { tone: "warn", text: "注意あり" } : null;
  }
}

/** 見つかったものの数。**読めていない間は、0件と言い切らない** */
function foundText(scan: ScanState, { indexed, engineNames, profiles }: AiLibraryContents) {
  if (scan.status === "idle" || scan.status === "loading") return "読み込み中…";
  if (!indexed) return "—";
  return `エンジン ${engineNames.length}件・評価関数と定跡のフォルダ ${profiles.length}件`;
}

function NextActionView({
  next,
  run,
}: {
  next: FolderNextAction;
  run: (action: FolderAction) => void;
}) {
  const { title, desc, primary, secondary } = next;
  return (
    <div className="engineFolder__next">
      <div className="engineFolder__nextBody">
        <p className="engineFolder__nextTitle">{title}</p>
        <p className="engineFolder__nextDesc">{desc}</p>
      </div>
      <div className="engineFolder__nextActions">
        <Button tone="accent" size="sm" onClick={() => run(primary.action)}>
          {primary.label}
        </Button>
        {secondary && (
          <Button size="sm" onClick={() => run(secondary.action)}>
            {secondary.label}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * エンジン管理タブの上の3つの節（エンジンのフォルダ、作成、フォルダの決まり）。
 *
 * **タブの直下に並べるので、断片で返す。** 節を包むと、節どうしの区切り（`SSection.scss` の `& + &`）が
 * 隣どうしでしか引かれないので、包んだ所で線が消える。
 *
 * 2と3はエンジンのフォルダの節が開いている間だけ出す。中の操作は全部1から始まるので、1が閉じていれば要らない。
 * うまくいっている人には1行だけを見せ、プリセットの一覧を押し下げない（利用者、2026-12-06）。
 */
export default function EngineFolderSections() {
  const { configLoaded, aiRootPath, scan, contents, actions } = useAiLibrary();
  const openOfficialSite = useOpenOfficialSite();
  const copy = useCopyText();

  const hasRoot = aiRootPath.trim().length > 0;
  const { enginesDir, engineNames, warnings } = contents;

  const { opens, setOpen } = useFolderFolds(
    foldsAtFirstRead({ configLoaded, hasRoot, scan, contents }),
  );
  // 閉じたままだと欄が描かれず、運ぶ先も赤字も無い。開いてから運ぶので、開いた描画を先に済ませる
  // 作成の節は「エンジンのフォルダ」を開いている間だけ描くので、両方を開く。作成の途中で
  // 「エンジンのフォルダ」を閉じた人に名前の失敗が返ると、片方だけでは欄も赤字も描かれない
  const revealNameInput = () =>
    flushSync(() => {
      setOpen("folder", true);
      setOpen("create", true);
    });
  const aiFolderForm = useAiFolderForm(actions.createAiFolder, revealNameInput);

  const next = folderNextAction({ hasRoot, scan, contents });
  const badge = badgeOf(hasRoot, scan, warnings.length);
  const scanReady = scan.status === "ready";
  const isScanning = scan.status === "loading";

  const run = (action: FolderAction) => {
    switch (action) {
      case "selectRoot":
        return void actions.selectRoot();
      case "rescan":
        return actions.rescan();
      case "createEnginesDir":
        return void actions.createEnginesDir();
      case "openAiRoot":
        return actions.openAiRoot();
      case "openEnginesDir":
        return actions.openEnginesDir();
      case "revealNameInput":
        return aiFolderForm.focusInput();
    }
  };

  /**
   * 評価関数と定跡のフォルダを作成できるか。
   *
   * TODO(#475): エンジンを置く前に作成したい人を `engineNames.length > 0` が止めている（Q-014）
   */
  const canCreateProfile = engineNames.length > 0;

  // 読み上げの領域は最初の節の、閉じても消えない所に置く。タブの直下に置くと、節どうしの区切り
  // （`& + &`）の間に挟まって線が消える
  const liveRegions = (
    <>
      <p className="engineFolder__announce" role="alert">
        {next?.failure ? `${next.title}。${next.desc}` : ""}
      </p>
      <p className="engineFolder__announce" role="status">
        {scanReady && warnings.length > 0 ? `検出された問題。${warnings.join("")}` : ""}
      </p>
    </>
  );

  return (
    <>
      <SFold
        title="エンジンのフォルダ"
        badge={badge && <SettingsBadge tone={badge.tone}>{badge.text}</SettingsBadge>}
        description="エンジン・評価関数・定跡を、決まった形で置くフォルダです。"
        open={opens.folder}
        onOpenChange={(open) => setOpen("folder", open)}
        liveRegions={liveRegions}
      >
        <div className="engineFolder">
          <SField label="場所">
            <div className="engineFolder__location">
              <SPath
                path={aiRootPath}
                placeholder="未設定（選択… からフォルダを選択してください）"
              />

              {/* 欄（パス）と同じ行に並ぶので、欄と同じ高さの md にする */}
              <div className="engineFolder__actions">
                <Button tone="accent" size="md" onClick={actions.selectRoot}>
                  <FolderOpen size={13} aria-hidden="true" />
                  選択…
                </Button>
                <Button
                  size="md"
                  onClick={actions.openAiRoot}
                  disabled={!hasRoot}
                  title="Finder/Explorer で開く"
                >
                  開く
                </Button>
                {canCreateEnginesDir(enginesDir) && (
                  <Button
                    tone="accent"
                    size="md"
                    onClick={actions.createEnginesDir}
                    disabled={isScanning}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    engines/ を作成
                  </Button>
                )}
                <Button
                  size="md"
                  onClick={actions.openEnginesDir}
                  disabled={!canRevealEnginesDir(enginesDir)}
                  title="engines/ を開く"
                >
                  engines/ を開く
                </Button>
                {/* パスの行の押すものは、ワークスペースのパスの行と同じ形（語つき）にする */}
                <Button
                  size="md"
                  onClick={() => void copy(aiRootPath, "パスをコピーできませんでした")}
                  disabled={!hasRoot}
                >
                  <Copy size={13} aria-hidden="true" />
                  コピー
                </Button>
              </div>
            </div>
          </SField>

          {hasRoot && (
            <SField label="見つかったもの" inline>
              <div className="engineFolder__found">
                <span className="engineFolder__count">{foundText(scan, contents)}</span>
                {!offersRescan(next) && (
                  <Button
                    size="sm"
                    onClick={actions.rescan}
                    isLoading={isScanning}
                    // 同じタブの検討プリセットにも「もう一度読み込む」があるので、読み上げで分ける
                    aria-label="エンジンのフォルダをもう一度読み込む"
                  >
                    <RefreshCcw size={13} aria-hidden="true" />
                    もう一度読み込む
                  </Button>
                )}
              </div>
            </SField>
          )}

          {/* 失敗の理由は、画面ではここだけに出す。読み上げは節の外の領域が持つ */}
          {next && <NextActionView next={next} run={run} />}

          {scanReady && warnings.length > 0 && (
            <div className="engineFolder__warnings">
              <p className="engineFolder__label">検出された問題</p>
              <ul className="engineFolder__warningList">
                {warnings.map((warning) => (
                  <li key={warning} className="engineFolder__warning">
                    <AlertTriangle size={13} aria-hidden="true" />
                    <span>{warning}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="engineFolder__guide">
            <p className="engineFolder__guideText">
              置き方の手順は、公式サイトのガイドで説明しています。
            </p>
            <Button size="sm" onClick={() => openOfficialSite("engineRegister")}>
              <ExternalLink size={13} aria-hidden="true" />
              ガイドを開く
            </Button>
          </div>
        </div>
      </SFold>

      {opens.folder && canCreateProfile && (
        <SFold
          title="評価関数と定跡のフォルダを作成"
          description="入力した名前のフォルダを作成し、中に eval/ と book/ も作成します。"
          open={opens.create}
          onOpenChange={(open) => setOpen("create", open)}
        >
          <div className="engineFolder">
            <AiFolderForm form={aiFolderForm} />
          </div>
        </SFold>
      )}

      {opens.folder && (
        <SFold
          title="フォルダの決まり"
          open={opens.rules}
          onOpenChange={(open) => setOpen("rules", open)}
        >
          <FolderRules />
        </SFold>
      )}
    </>
  );
}
