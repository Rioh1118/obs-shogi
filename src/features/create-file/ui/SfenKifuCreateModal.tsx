import { useURLParams } from "@/shared/lib/router/useURLParams";
import SfenKifuCreateDialog from "@/features/create-file/ui/SfenKifuCreateDialog";

export default function SfenKifuCreateModal() {
  const { params, closeModal } = useURLParams();
  const isOpen = params.modal === "sfen-kifu-create";

  return (
    isOpen && params.sfen && <SfenKifuCreateDialog sfen={params.sfen} closeModal={closeModal} />
  );
}
