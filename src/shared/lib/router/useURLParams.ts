import { useSearchParams, useNavigate } from "react-router";
import { useCallback, useMemo } from "react";

export type ModalType =
  | "settings"
  | "create-file"
  | "position-search"
  | "study-position-save"
  | "study-positions"
  | "file-search"
  | "kifu-header"
  | "game-start";

/** 盤の向き。後手を手前に表示する場合だけ値がある。先手を手前に表示する場合は `undefined` である */
export type PovType = "gote";

/** 全部のモーダルの、タブの名前。モーダルごとに有効な値は、モーダルが検査する */
export type TabType =
  "engine" | "display" | "keybindings" | "workspace" | "update" | "create" | "import";

export type DockViewType = "analysis" | "book" | "play" | "trend";

export type URLParams = {
  modal?: ModalType;
  dir?: string;
  tab?: TabType;
  /** ドックに表示するビュー。`undefined` の場合は、設定の値を使用する */
  dock?: DockViewType;
  pov?: PovType;
  /** 局面検索、課題局面の登録、棋譜の作成が使用する局面。`undefined` の場合は、局面検索と課題局面の登録では盤に表示している局面、棋譜の作成では平手を使用する */
  sfen?: string;
  /** モーダルを閉じた後に表示するモーダル */
  returnTo?: ModalType;
};

type UpdateOptions = { replace?: boolean };

/**
 * URL のクエリの値と、変更する関数を返す。
 *
 * `params` の値は、URL の文字列のままで、有効な値かどうかを検査していない（`pov` を除く）。
 * 1つの操作で2回変更すると、2回目の変更が1回目の変更を取り消す。`closeModal` と同時に変更する値は、`also` に渡す。
 */
export function useURLParams() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const params: URLParams = useMemo(() => {
    const povRaw = searchParams.get("pov");
    const pov = povRaw === "gote" ? povRaw : undefined;

    return {
      modal: (searchParams.get("modal") as URLParams["modal"]) || undefined,
      dir: searchParams.get("dir") || undefined,
      tab: (searchParams.get("tab") as TabType) || undefined,
      dock: (searchParams.get("dock") as DockViewType) || undefined,
      pov,
      sfen: searchParams.get("sfen") || undefined,
      returnTo: (searchParams.get("returnTo") as ModalType) || undefined,
    };
  }, [searchParams]);

  const updateParams = useCallback(
    (newParams: Partial<URLParams>, opts: UpdateOptions = { replace: true }) => {
      const currentParams = new URLSearchParams(searchParams);

      Object.entries(newParams).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          currentParams.set(key, String(value));
        } else {
          currentParams.delete(key);
        }
      });

      navigate(`?${currentParams.toString()}`, {
        replace: opts.replace ?? true,
      });
    },
    [searchParams, navigate],
  );

  const openModal = useCallback(
    (modalType: URLParams["modal"], extra?: Partial<URLParams>, opts?: UpdateOptions) => {
      updateParams(
        {
          ...extra,
          modal: modalType,
        },
        { replace: opts?.replace ?? false },
      );
    },
    [updateParams],
  );

  const closeModal = useCallback(
    ({ skipReturn = false, also }: { skipReturn?: boolean; also?: Partial<URLParams> } = {}) => {
      const returnTo = searchParams.get("returnTo") as ModalType | null;
      if (!skipReturn && returnTo) {
        updateParams({
          ...also,
          modal: returnTo,
          sfen: undefined,
          returnTo: undefined,
          dir: undefined,
          tab: undefined,
        });
      } else {
        updateParams({
          ...also,
          modal: undefined,
          dir: undefined,
          tab: undefined,
          sfen: undefined,
          returnTo: undefined,
        });
      }
    },
    [searchParams, updateParams],
  );

  return {
    params,
    updateParams,
    openModal,
    closeModal,
  };
}
