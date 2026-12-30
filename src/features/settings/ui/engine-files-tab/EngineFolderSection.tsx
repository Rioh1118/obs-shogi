import { useId } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { offersRescan } from "@/features/settings/lib/folderNextAction";
import { folderBadge, foundLines } from "@/features/settings/lib/folderStatus";
import type { EngineFolder } from "@/features/settings/model/useEngineFolder";
import { FolderActions } from "@/features/settings/ui/engine-files-tab/FolderActions";
import { FolderRules } from "@/features/settings/ui/engine-files-tab/FolderRules";
import { FolderWarnings } from "@/features/settings/ui/engine-files-tab/FolderWarnings";
import { GuideLink } from "@/features/settings/ui/engine-files-tab/GuideLink";
import { ProfileForm } from "@/features/settings/ui/engine-files-tab/ProfileForm";
import { SSection } from "@/features/settings/ui/kit";
import SettingsBadge from "@/features/settings/ui/kit/SettingsBadge";
import Button from "@/shared/ui/Button/Button";
import SoftBreakText from "@/shared/ui/SoftBreakText";
import "@/features/settings/ui/engine-files-tab/EngineFolderSection.scss";

/** エンジンのフォルダの場所と件数。詳細を開くと、フォルダの操作と、フォルダの決まりを表示する。 */
export function EngineFolderSection({ folder }: { folder: EngineFolder }) {
  const { path, hasRoot, scan, contents, warnings, actions, next, isOpen, setOpen } = folder;
  const detailId = useId();
  const badge = folderBadge(hasRoot, scan, warnings.length);
  // TODO(#475): エンジンを配置する前に、評価関数と定跡のフォルダを作成できるようにする。
  const canCreateProfile = contents.engineNames.length > 0;

  return (
    <SSection
      title="エンジンのフォルダ"
      badge={badge && <SettingsBadge tone={badge.tone}>{badge.text}</SettingsBadge>}
      actions={
        <Button
          size="sm"
          className="engineFolder__toggle"
          aria-label={`エンジンのフォルダの詳細を${isOpen ? "閉じる" : "表示"}`}
          aria-expanded={isOpen}
          aria-controls={detailId}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? (
            <ChevronDown size={14} aria-hidden="true" />
          ) : (
            <ChevronRight size={14} aria-hidden="true" />
          )}
          {isOpen ? "閉じる" : "詳細"}
        </Button>
      }
    >
      <div className="engineFolder">
        <div>
          <p className="engineFolder__path">{hasRoot ? <SoftBreakText text={path} /> : "未設定"}</p>
          {hasRoot &&
            foundLines(scan, contents).map((line) => (
              <p key={line} className="engineFolder__count">
                {line}
              </p>
            ))}
        </div>

        {warnings.length > 0 && <FolderWarnings warnings={warnings} />}

        {isOpen && (
          <div className="engineFolder" id={detailId}>
            <FolderActions
              path={path}
              hasRoot={hasRoot}
              enginesDir={contents.enginesDir}
              isScanning={scan.status === "loading"}
              showsRescan={hasRoot && !offersRescan(next)}
              actions={actions}
            />
            {canCreateProfile && (
              <div>
                <h4 className="engineFolder__label">評価関数と定跡のフォルダを作成</h4>
                <ProfileForm form={folder.profileForm} />
              </div>
            )}
            <FolderRules />
            <GuideLink />
          </div>
        )}
      </div>
    </SSection>
  );
}
