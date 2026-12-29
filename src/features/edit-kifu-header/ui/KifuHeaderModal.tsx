import { useState } from "react";

import { useGame } from "@/entities/game";
import { useURLParams } from "@/shared/lib/router/useURLParams";
import KifuHeaderDialog from "@/features/edit-kifu-header/ui/KifuHeaderDialog";

/** 開いた時点で盤に読み込んでいる棋譜の情報を表示する。棋譜がない場合は、何も表示しない。 */
function OpenedKifuHeader({ closeModal }: { closeModal: () => void }) {
  const { view } = useGame();
  const [opened] = useState(() => view.kifu?.headerForm() ?? null);

  return opened && <KifuHeaderDialog opened={opened} closeModal={closeModal} />;
}

export default function KifuHeaderModal() {
  const { params, closeModal } = useURLParams();

  return params.modal === "kifu-header" && <OpenedKifuHeader closeModal={closeModal} />;
}
