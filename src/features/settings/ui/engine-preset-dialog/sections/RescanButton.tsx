import Button from "@/shared/ui/Button/Button";

export default function RescanButton({
  loading,
  onClick,
}: {
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="sm"
      onClick={onClick}
      busy={loading}
      aria-label="エンジンのフォルダをもう一度読み込む"
    >
      もう一度読み込む
    </Button>
  );
}
