import ModalHead from "@/shared/ui/ModalHead";
import "@/features/position-search/ui/PositionSearchModalHeader.scss";

type Props = {
  title: string;
  isSearching: boolean;
};

export default function PositionSearchModalHeader({ title, isSearching }: Props) {
  return (
    <ModalHead title={title}>
      {isSearching && (
        <span className="pos-search__spinner" title="検索中" aria-live="polite">
          <span className="pos-search__spinIcon" aria-hidden="true" />
        </span>
      )}
    </ModalHead>
  );
}
