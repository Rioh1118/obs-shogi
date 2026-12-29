import type { FsError } from "@/entities/file-tree";
import type { ConflictDescription } from "@/features/file-conflict/lib/describeConflict";
import SoftBreakText from "@/shared/ui/SoftBreakText";

function PathEntry({ label, path }: { label: string; path: string | null }) {
  if (!path) return null;
  return (
    <>
      <dt className="file-conflict__label">{label}</dt>
      <dd className="file-conflict__path">
        <SoftBreakText text={path} />
      </dd>
    </>
  );
}

type Props = {
  description: ConflictDescription;
  error: FsError;
};

export default function ConflictMeta({ description, error }: Props) {
  return (
    <dl className="file-conflict__meta">
      <dt className="file-conflict__label">操作</dt>
      <dd className="file-conflict__value">{description.action}</dd>

      <dt className="file-conflict__label">種別</dt>
      <dd className="file-conflict__value">{description.noun}</dd>

      <dt className="file-conflict__label">入力した名前</dt>
      <dd className="file-conflict__value">{description.requestedName}</dd>

      <PathEntry label="元の項目" path={description.source} />
      <PathEntry label="保存先 / 移動先" path={description.destination} />
      <PathEntry label="既に存在する項目" path={error.existingPath ?? error.path ?? null} />
    </dl>
  );
}
