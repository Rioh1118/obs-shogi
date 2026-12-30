import type { FolderAction, FolderNextAction } from "@/features/settings/lib/folderNextAction";
import Button from "@/shared/ui/Button/Button";
import "@/features/settings/ui/engine-files-tab/EngineFolderSection.scss";

type Props = {
  /** 表示する案内がない場合は `null` */
  next: FolderNextAction | null;
  warnings: readonly string[];
  run: (action: FolderAction) => void;
};

/** エンジンのフォルダの準備で、次に実行する操作の案内。プリセットの一覧の上に表示する。 */
export function FolderNextStep({ next, warnings, run }: Props) {
  const secondary = next?.secondary;

  return (
    <>
      {/* VoiceOver は、文と同時に追加した `role="alert"` の要素を読み上げないので、要素を常に配置する。 */}
      <p className="engineFolder__announce" role="alert">
        {next?.failure ? `${next.title}。${next.desc}` : ""}
      </p>
      <p className="engineFolder__announce" role="status">
        {warnings.length > 0 ? `検出された問題。${warnings.join("")}` : ""}
      </p>
      {next && (
        <div className="engineFolder__next">
          <p
            className={
              next.failure
                ? "engineFolder__nextTitle engineFolder__nextTitle--failure"
                : "engineFolder__nextTitle"
            }
          >
            {next.title}
          </p>
          <p className="engineFolder__nextDesc">{next.desc}</p>
          <div className="engineFolder__actions">
            <Button tone="primary" size="sm" onClick={() => run(next.primary.action)}>
              {next.primary.label}
            </Button>
            {secondary && (
              <Button size="sm" onClick={() => run(secondary.action)}>
                {secondary.label}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
