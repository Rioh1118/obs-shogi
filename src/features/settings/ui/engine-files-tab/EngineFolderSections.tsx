import { flushSync } from "react-dom";
import { ExternalLink, RefreshCcw } from "lucide-react";

import {
  folderNextAction,
  foldsAtFirstRead,
  offersRescan,
  type FolderAction,
} from "@/features/settings/lib/folderNextAction";
import { folderBadge, foundText } from "@/features/settings/lib/folderStatus";
import { useEngineFiles } from "@/features/settings/model/useEngineFiles";
import { useFolderFolds } from "@/features/settings/model/useFolderFolds";
import { useOpenOfficialSite } from "@/features/settings/model/useOpenOfficialSite";
import { useProfileForm } from "@/features/settings/model/useProfileForm";
import { FolderLocation } from "@/features/settings/ui/engine-files-tab/FolderLocation";
import { FolderNextStep } from "@/features/settings/ui/engine-files-tab/FolderNextStep";
import { FolderRules } from "@/features/settings/ui/engine-files-tab/FolderRules";
import { FolderWarnings } from "@/features/settings/ui/engine-files-tab/FolderWarnings";
import { ProfileForm } from "@/features/settings/ui/engine-files-tab/ProfileForm";
import { SField, SFold } from "@/features/settings/ui/kit";
import SettingsBadge from "@/features/settings/ui/kit/SettingsBadge";
import Button from "@/shared/ui/Button/Button";
import "@/features/settings/ui/engine-files-tab/EngineFolderSections.scss";

export default function EngineFolderSections() {
  const { configLoaded, engineRootPath, scan, contents, actions } = useEngineFiles();
  const openOfficialSite = useOpenOfficialSite();

  const hasRoot = engineRootPath.trim().length > 0;
  const isScanning = scan.status === "loading";
  const warnings = scan.status === "ready" ? contents.warnings : [];
  const next = folderNextAction({ hasRoot, scan, contents });
  const badge = folderBadge(hasRoot, scan, warnings.length);

  const { opens, setOpen } = useFolderFolds(
    foldsAtFirstRead({ configLoaded, hasRoot, scan, contents }),
  );
  const revealNameInput = () =>
    flushSync(() => {
      setOpen("folder", true);
      setOpen("create", true);
    });
  const profileForm = useProfileForm(actions.createProfile, revealNameInput);

  const run = (action: FolderAction) => {
    switch (action) {
      case "selectRoot":
        return void actions.selectRoot();
      case "rescan":
        return actions.rescan();
      case "createEnginesDir":
        return void actions.createEnginesDir();
      case "openEngineRoot":
        return actions.openEngineRoot();
      case "openEnginesDir":
        return actions.openEnginesDir();
      case "revealNameInput":
        return profileForm.focusInput();
    }
  };

  // TODO(#475): エンジンを配置する前に、評価関数と定跡のフォルダを作成できるようにする。
  const canCreateProfile = contents.engineNames.length > 0;

  const liveRegions = (
    <>
      <p className="engineFolder__announce" role="alert">
        {next?.failure ? `${next.title}。${next.desc}` : ""}
      </p>
      <p className="engineFolder__announce" role="status">
        {warnings.length > 0 ? `検出された問題。${warnings.join("")}` : ""}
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
          <FolderLocation
            path={engineRootPath}
            hasRoot={hasRoot}
            enginesDir={contents.enginesDir}
            isScanning={isScanning}
            actions={actions}
          />

          {hasRoot && (
            <SField label="見つかったもの" inline>
              <div className="engineFolder__found">
                <span className="engineFolder__count">{foundText(scan, contents)}</span>
                {!offersRescan(next) && (
                  <Button
                    size="sm"
                    onClick={actions.rescan}
                    isLoading={isScanning}
                    aria-label="エンジンのフォルダをもう一度読み込む"
                  >
                    <RefreshCcw size={13} aria-hidden="true" />
                    もう一度読み込む
                  </Button>
                )}
              </div>
            </SField>
          )}

          {next && <FolderNextStep next={next} run={run} />}
          {warnings.length > 0 && <FolderWarnings warnings={warnings} />}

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
            <ProfileForm form={profileForm} />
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
