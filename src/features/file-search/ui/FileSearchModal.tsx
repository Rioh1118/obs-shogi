import { useCallback } from "react";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import Modal from "@/shared/ui/Modal";
import { useKifuCatalog } from "@/features/file-search/model/useKifuCatalog";
import FileSearchDialog from "@/features/file-search/ui/FileSearchDialog";

export default function FileSearchModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "file-search";
  const catalog = useKifuCatalog(isOpen);

  const close = useCallback(() => closeModal(), [closeModal]);
  const closeWithoutReturn = useCallback(() => closeModal({ skipReturn: true }), [closeModal]);

  if (!isOpen) return null;

  return (
    <Modal
      onClose={close}
      label="棋譜検索"
      variant="dialog"
      size="md"
      scroll="none"
      anchor="top"
      className="file-search-modal"
      showCloseButton
    >
      <FileSearchDialog catalog={catalog} onOpened={closeWithoutReturn} />
    </Modal>
  );
}
