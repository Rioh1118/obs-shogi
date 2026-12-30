import { useURLParams } from "@/shared/lib/router/useURLParams";

/** 盤の局面を検索するパネルが開いているかどうかと、開く操作と閉じる操作を切り替える関数を返す。 */
export function usePositionSearchToggle() {
  const { params, openModal, closeModal } = useURLParams();
  const isOpen = params.modal === "position-search" && params.sfen === undefined;

  const toggle = () => {
    if (isOpen) closeModal();
    else openModal("position-search", { sfen: undefined, returnTo: undefined });
  };

  return { isOpen, toggle };
}
