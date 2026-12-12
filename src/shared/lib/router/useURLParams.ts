import { useSearchParams, useNavigate } from "react-router";
import { useCallback, useMemo } from "react";

export type ModalType =
  | "navigation"
  | "settings"
  | "create-file"
  | "position-search"
  | "study-position-save"
  | "study-positions"
  | "sfen-kifu-create"
  | "file-search"
  | "kifu-header"
  | "game-start";

/**
 * 盤の向き。**後手が手前のときだけ値が付く。**
 *
 * 既定（先手が手前）は値の欠落で表す。`"sente"` を受けると同じ状態に2つの表現が
 * できて、`pov === undefined` を「先手が手前」の判定として写した読み手が
 * `"sente"` で黙って外れる。
 */
export type PovType = "gote";

/**
 * `tab` に書ける値。モーダルごとの語彙をここに集める。
 *
 * `string` にすると実在しない値を渡しても何も起きない。受け側（`SettingsPanel`）は知らない値を
 * 既定のタブへ落とすので、**押した先が違うだけで、型検査もテストも通る**。
 *
 * 持ち主は各モーダルなので、増やすときは両側を直す（`features/settings/model/tabs.ts` が `satisfies` で合わせている）。
 * どのモーダルにどの値が有効かはここでは言えない。`openModal` は `modal` と `tab` を別々に受ける。
 */
export type TabType = "workspace" | "engine" | "display" | "keybindings" | "create" | "import";

/**
 * `dock` に書ける値。ドックのタブになれるビューの語彙をここに集める。
 *
 * `string` にしない理由は `TabType` と同じ。受け側は `entities/dock` の `resolveDockView`。
 * 一覧の持ち主は `entities/dock/model/views.ts` で、`satisfies` で合わせてあるので片方だけ増やすと tsc が落ちる。
 *
 * 対局のタブは `play`。`game` は棋譜を読む側が持っていて
 * （`entities/game`、`docs/state-transitions/game.md`）、2つの状態機械は交わらない。
 */
export type DockViewType = "analysis" | "book" | "play" | "trend";

export type URLParams = {
  modal?: ModalType;
  tesuu?: number;
  branch?: string;
  dir?: string;
  tab?: TabType;
  /** ドックで見ているビュー。**欠けているときの既定は設定が決める**（`entities/dock`） */
  dock?: DockViewType;
  pov?: PovType;
  /** 局面検索・課題局面登録に渡す検索対象SFEN（省略時は現在局面） */
  sfen?: string;
  /** モーダルを閉じたとき戻る先のモーダル */
  returnTo?: ModalType;
};

type UpdateOptions = { replace?: boolean };

export function useURLParams() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const params: URLParams = useMemo(() => {
    const povRaw = searchParams.get("pov");
    const pov = povRaw === "gote" ? povRaw : undefined;

    return {
      tesuu: searchParams.get("tesuu") ? Number(searchParams.get("tesuu")) : undefined,
      branch: searchParams.get("branch") || undefined,
      modal: (searchParams.get("modal") as URLParams["modal"]) || undefined,
      dir: searchParams.get("dir") || undefined,
      // URL は誰でも書けるので、値は受け側が検査する（`SettingsPanel` の `isTabKey`）。
      // ここで型を名乗るのは渡す側を止めるため
      tab: (searchParams.get("tab") as TabType) || undefined,
      // `tab` と同じく、値を検査するのは受け側（`resolveDockView`）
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

  // `skipReturn` は確定操作など、`returnTo` へ戻さず閉じるときに使う。
  // `also` は閉じるのと同じ移動で書く値。別の `updateParams` に分けると、2回目が古い URL から組まれ、
  // 閉じたことを打ち消す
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

  const navigateToPosition = useCallback(
    (tesuu: number, branch?: string) => {
      updateParams({ tesuu, branch, modal: undefined });
    },
    [updateParams],
  );

  return {
    params,
    updateParams,
    openModal,
    closeModal,
    navigateToPosition,
  };
}
