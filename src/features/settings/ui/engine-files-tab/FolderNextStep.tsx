import type { FolderAction, FolderNextAction } from "@/features/settings/lib/folderNextAction";
import Button from "@/shared/ui/Button/Button";

type Props = {
  next: FolderNextAction;
  run: (action: FolderAction) => void;
};

export function FolderNextStep({ next, run }: Props) {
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
