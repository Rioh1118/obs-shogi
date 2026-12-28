import Button from "@/shared/ui/Button/Button";
import { FsErrorView, fsErrorTier, type FsError } from "@/entities/file-tree";

type Props = {
  error: FsError;
  onRetry: () => void;
  onDismiss?: () => void;
  isRetrying?: boolean;
  // TODO(#277): `run` の失敗を表示できるようになったら、型を `NotifyAction` に統一する
  fallback?: { label: string; run: () => void };
};

export default function FileTreeErrorNotice({
  error,
  onRetry,
  onDismiss,
  isRetrying,
  fallback,
}: Props) {
  const canRetry = fsErrorTier(error.code) === "warning";

  return (
    <FsErrorView
      error={error}
      actions={
        <>
          {onDismiss && (
            <Button onClick={onDismiss} disabled={isRetrying}>
              閉じる
            </Button>
          )}
          {fallback && (
            <Button tone={canRetry ? "neutral" : "accent"} onClick={fallback.run}>
              {fallback.label}
            </Button>
          )}
          {canRetry && (
            <Button tone="accent" onClick={onRetry} isLoading={isRetrying}>
              {isRetrying ? "読み込み中…" : "もう一度読み込む"}
            </Button>
          )}
        </>
      }
    />
  );
}
