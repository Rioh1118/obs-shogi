import { useOverlayLayer } from "@/shared/lib/overlayStack";
import { isImeComposing, isUnmodified } from "@/shared/lib/keyEvent";
import { opensRowMenu } from "@/shared/lib/menuKeys";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import "@/widgets/kifu-stream/ui/KifuStreamList.scss";
import KifuMoveActions from "@/widgets/kifu-stream/ui/KifuMoveActions";
import { useGame } from "@/entities/game";
import { kifuListMarker } from "@/features/kifu-navigation-keys";
import {
  cursorKey,
  descendTo,
  plannedCursorFrom,
  ROOT_CURSOR,
  type CursorPath,
  type ForkPointer,
} from "@/entities/kifu/model/cursor";
import {
  branchLabel,
  forkIndexOrNull,
  neighborBranchIndex,
  MAIN_LINE,
  type BranchIndex,
  type DeleteQuery,
  type SwapQuery,
} from "@/entities/kifu/model/branch";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import KifuMoveCard from "@/widgets/kifu-stream/ui/KifuMoveCard";
import type { StreamRow } from "@/entities/game";
import {
  branchIndexFromRow,
  resolveForkSelection,
} from "@/widgets/kifu-stream/lib/cursorSelection";
import { scrollToRowSafeZone } from "@/widgets/kifu-stream/lib/scrollToRowSafeZone";
import { kifuRowId } from "@/widgets/kifu-stream/lib/rowId";
import {
  useBranchDeleteConfirm,
  type PendingDelete,
} from "@/widgets/kifu-stream/model/useBranchDeleteConfirm";
import { useListFocus } from "@/widgets/kifu-stream/model/useListFocus";
import { usePointedRow } from "@/widgets/kifu-stream/model/usePointedRow";
import KifuCommentNote from "@/features/kifu-comment-note/ui/KifuCommentNote";

/**
 * 連続移動とみなす間隔（ミリ秒）。これ以内の再入なら、譲る側は撃たず、
 * 撃つ側も smooth をやめて追従を優先する。`revealRow` の2つの判断がこれを共有する。
 * 値の根拠は未測定の経験則。
 */
const RECENT_SCROLL_MS = 120;

/** 付箋。モーダルは `aria-modal="true"` なので当たらない */
const NOTE = '[role="dialog"][aria-modal="false"]';

/**
 * 行から開くサーフェス。同時に開くのは1つだけで、どれかを開くと他は閉じる。
 *
 * 削除の確認はこの外にある。確認はモーダルで、`useBranchDeleteConfirm` が持つ。
 */
type OpenFace =
  | { kind: "fork"; te: number; anchorEl: HTMLButtonElement }
  | { kind: "move"; te: number; anchorRect: DOMRect }
  | {
      kind: "comment";
      cursor: CursorPath;
      anchorEl: HTMLButtonElement;
      /**
       * 開いた時点で盤に載っていた棋譜（`boardSeq`）。ここが今と違うなら、
       * 書き込み先と中身が食い違っている。**パスでは代用できない**（`PendingDelete` と同じ理由）
       */
      boardSeq: number;
    };

/**
 * 確認に出す一文。
 *
 * 主語を空にしない。1手目も手数も欠けたときに `.filter(Boolean).join()` で組むと
 * 「が削除されます。」で始まる文になり、**何が消えるのか1つも書かれていない確認**を
 * 取り消せない操作に出すことになる。1手目が読めなければ「本譜」か「変化N」を主語にする。
 */
function describeDelete(pending: PendingDelete): string {
  const what = pending.firstMove ? `${pending.firstMove} から先` : pending.label;
  const size = pending.moveCount === null ? "手数は数えられませんでした" : `${pending.moveCount}手`;
  return `${what}（${size}）が削除されます。この操作は取り消せません。棋譜ファイルもすぐ書き換わります。`;
}

/**
 * 1行の高さ。流す先をこの倍数に揃えると、上端の行が途中で切れない。
 *
 * いまの手はコメントのぶん広がるので、両端の低い方を取る（広がるのは1行だけ）。
 */
function rowUnit(list: HTMLElement): number {
  const heights = [list.firstElementChild, list.lastElementChild].map((el) =>
    el instanceof HTMLElement ? el.offsetHeight : 0,
  );
  return Math.max(1, Math.min(...heights));
}

/**
 * 付箋を置く基準。押したボタンでなく行全体にする。いまの手の行はボタンの下にコメントの文を出すので、
 * ボタンの下に置くと付箋がその文に重なり、文の上半分だけが帯のように見える
 */
function rowOf(button: HTMLElement): HTMLElement {
  return button.closest<HTMLElement>(".kifu-row") ?? button;
}

export default function KifuStreamList() {
  const { state, view, goToIndex, applyCursor, deleteBranch, swapBranches, isHiddenCommentLine } =
    useGame();
  const { pendingDelete, isDeleting, requestDelete, confirmDelete, cancelDelete } =
    useBranchDeleteConfirm(deleteBranch, state.boardSeq);

  const listRef = useRef<HTMLDivElement | null>(null);
  const lastScrollAtRef = useRef<number>(0);

  const [openFace, setOpenFace] = useState<OpenFace | null>(null);
  const openFork = openFace?.kind === "fork" ? openFace : null;
  const openMoveMenu = openFace?.kind === "move" ? openFace : null;
  const openComment = openFace?.kind === "comment" ? openFace : null;
  // Escape は重なったサーフェスのうち最上位の1枚だけが受ける。最上位かは `useOverlayLayer` の返す関数に問う
  const isTop = useOverlayLayer(openFork !== null);
  const isMoveMenuTop = useOverlayLayer(openMoveMenu !== null);

  const forkMenuRef = useRef<HTMLDivElement | null>(null);
  const lastAnchorRef = useRef<HTMLButtonElement | null>(null);
  const lastForkTeRef = useRef<number | null>(null);

  // 行を組むのも、行から局面を選び直すのも、分岐の計画しか読まない。いまの手数を入れると、
  // 1手ごとに全行と、行へ渡す関数が作り直される
  const branchPlan = state.branchPlan;
  const hasCursor = state.cursor !== null;
  const planFromStart = useMemo(
    () => (hasCursor ? plannedCursorFrom(ROOT_CURSOR, branchPlan) : null),
    [hasCursor, branchPlan],
  );

  const kifu = view.kifu;

  // TODO(#277): `streamRows` は盤上で再生できない手で投げる。正規化に失敗して
  // 未正規化のまま開いた棋譜で起きる。ここはレンダ中なので、棋譜ペインを包む AppErrorBoundary が
  // 受けて一覧ごと unmount される。try で包むだけだと読める手まで消えるので、復帰導線と一緒に直す。
  const rows = useMemo(() => {
    if (!kifu) return [];
    return kifu.streamRows(branchPlan, isHiddenCommentLine);
  }, [kifu, branchPlan, isHiddenCommentLine]);

  const totalMoves = kifu ? view.totalMoves : 0;
  const currentTesuu = view.currentTesuu;

  const { focusList, settleFocus, returnFocus } = useListFocus(listRef, currentTesuu);
  const clearPointedRow = usePointedRow(`${state.boardSeq}/${state.cursor?.tesuuPointer ?? ""}`);

  /**
   * `kind` のサーフェスが開いていれば閉じる。別のサーフェスが開いていたら触らない。
   *
   * 閉じる経路はそれぞれ自分のサーフェスだけを知っている。`onClickRow` は `closeFace("fork")` と
   * `closeFace("move")` を呼ぶので、無条件に空にすると、行を押したときに開いているノートまで閉じる。
   */
  const closeFace = useCallback((kind: OpenFace["kind"]) => {
    setOpenFace((prev) => (prev?.kind === kind ? null : prev));
  }, []);

  const closeMoveMenu = useCallback(() => closeFace("move"), [closeFace]);

  /** Escape と Tab で閉じたとき。開いたのは一覧なので、一覧へ返す */
  const closeMoveMenuAndFocus = useCallback(() => {
    closeMoveMenu();
    focusList();
  }, [closeMoveMenu, focusList]);

  /**
   * 行を見える位置へ戻す。位置合わせの入口はここ1つで、幾何の計算は
   * `scrollToRowSafeZone` が持つ。
   *
   * 行は scroller の中を id で引く。`closest` で親を辿ると unmount 済みの行を掴み、
   * 切り離された要素の `offsetTop` は 0 なのでリストが先頭まで飛ぶ。
   *
   * `yieldToRecent` は「直前に誰かが位置を決めていたら譲る」。局面が変わる経路では
   * カーソル変化の effect が先に走っており、同じ行へ撃ち直すと effect が選んだ
   * smooth を開始直後に打ち切ってしまう。
   */
  const revealRow = useCallback((te: number, yieldToRecent: boolean) => {
    const scroller = listRef.current;
    const rowEl = scroller?.querySelector<HTMLElement>(`#${kifuRowId(te)}`);
    if (!scroller || !rowEl) return;

    const now = performance.now();
    const dt = now - lastScrollAtRef.current;
    if (yieldToRecent && dt < RECENT_SCROLL_MS) return;
    lastScrollAtRef.current = now;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    scrollToRowSafeZone(
      scroller,
      rowEl,
      reduced || dt < RECENT_SCROLL_MS ? "auto" : "smooth",
      rowUnit(scroller),
    );
  }, []);

  /** 一覧の外へ流れていれば、見える位置へ戻す。見えている行は動かさない */
  const revealHiddenRow = useCallback(
    (te: number) => {
      const list = listRef.current;
      const rowEl = list?.querySelector<HTMLElement>(`#${kifuRowId(te)}`);
      if (!list || !rowEl) return;

      const box = list.getBoundingClientRect();
      const rect = rowEl.getBoundingClientRect();
      if (rect.top < box.top || rect.bottom > box.bottom) revealRow(te, false);
    },
    [revealRow],
  );

  const closeCommentNote = useCallback(() => {
    // 付箋が消えると、中にあったフォーカスはどこにも無くなる。ほかの部品が持っていなければ、開いた側へ返す。
    // `body` も見る。編集欄は Escape で自分からフォーカスを手放すので、ここに来たときは既に外れている
    const focused = document.activeElement;
    if (openComment && (!focused || focused === document.body || focused.closest(NOTE))) {
      returnFocus(openComment.anchorEl);
      revealHiddenRow(openComment.cursor.tesuu);
    }
    closeFace("comment");
  }, [closeFace, openComment, returnFocus, revealHiddenRow]);

  const closeForkMenu = useCallback(
    (focusAnchor: boolean) => {
      const anchor = lastAnchorRef.current;
      const te = lastForkTeRef.current;
      closeFace("fork");
      if (!focusAnchor) return;

      requestAnimationFrame(() => {
        // いまの手の行のバッジでなければ、`settleFocus` が一覧へ移す
        returnFocus(anchor);

        // 局面が変わらない経路（Escape、選択済みの項目を押す）ではカーソル変化の effect が
        // 走らない。メニューは portal でアンカーに追従するので、開いたままリストを流すと
        // アンカーは画面外に出ている。ここで戻さないと、開いていた行が見えない場所に残る。
        if (te != null) revealRow(te, true);
      });
    },
    [closeFace, returnFocus, revealRow],
  );

  // KifuMoveCard は memo なので、行に渡すハンドラは安定した参照でなければならない。
  // インラインのアロー関数を挟むと全行の memo が外れる。
  const closeForkMenuAndFocus = useCallback(() => closeForkMenu(true), [closeForkMenu]);

  const toggleMoveMenu = useCallback((te: number, anchorRect: DOMRect) => {
    setOpenFace((prev) =>
      prev?.kind === "move" && prev.te === te ? null : { kind: "move", te, anchorRect },
    );
  }, []);

  const onSwapBranch = useCallback(
    async (
      te: number,
      branchForkPointers: ForkPointer[],
      branchIndex: BranchIndex,
      dir: "up" | "down",
    ) => {
      const a = branchIndex;
      const b = neighborBranchIndex(branchIndex, dir);
      if (b < MAIN_LINE) return;

      const query: SwapQuery = {
        te,
        forkPointers: branchForkPointers,
        a,
        b,
      };
      // TODO(#277): 失敗を画面に出す場所がまだ無い。失敗したときは `swapBranches` が
      // メモリの棋譜を戻すので、並びが元のまま残るだけになる。
      await swapBranches(query); // async-result-ignored: 失敗を出す場所が無い
    },
    [swapBranches],
  );

  // 押した瞬間には消さない。**確認を挟む。**
  //
  // 分岐メニューの「削除」は「上へ」「下へ」と同じポップオーバーの中にあり、
  // 区切り線1本しか隔てていない。取り消しは無く、
  // `deleteBranch` は消したうえで元のファイルへ即書き込む。誤クリックでも同じ結果になる。
  const onDeleteBranch = useCallback(
    (te: number, branchForkPointers: ForkPointer[], branchIndex: BranchIndex) => {
      const query: DeleteQuery = {
        te,
        forkPointers: branchForkPointers,
        target: branchIndex,
      };

      const row = rows.find((r) => r.te === te);
      const forkIndex = forkIndexOrNull(branchIndex) ?? undefined;

      // 数えるのは実際に消す関数と同じ経路で、指す変化を解決できないクエリはここで投げる。
      // そのときは数を伏せて確認だけ出す。**数が出ないことを理由に確認を飛ばさない。**
      // 投げなかったことは削除が通る保証にならない。数えるときはカーソルを渡さないので、
      // `deleteBranchInKifu` がカーソルの検査で投げる経路はここでは起きない。
      let moveCount: number | null = null;
      if (kifu) {
        try {
          moveCount = kifu.movesToDelete(query);
        } catch {
          moveCount = null;
        }
      }

      closeFace("fork");
      closeFace("move");
      // 押した項目は、確認が開くのと同じコミットで消える。先に一覧へ移しておくと、確認を閉じたときここへ戻る
      focusList();
      requestDelete({
        query,
        label: branchLabel(forkIndex),
        firstMove: (forkIndex === undefined ? row?.mainText : row?.forkTexts[forkIndex]) ?? "",
        moveCount,
      });
    },
    [rows, kifu, closeFace, focusList, requestDelete],
  );

  const onOpenComment = useCallback(
    (row: StreamRow, anchorEl: HTMLButtonElement) => {
      if (!planFromStart) return;

      const cursor = descendTo(planFromStart, row.te, row.selectedForkIndex);

      setOpenFace({ kind: "comment", cursor, anchorEl, boardSeq: state.boardSeq });
    },
    [planFromStart, state.boardSeq],
  );

  const onClickRow = useCallback(
    (te: number) => {
      closeForkMenu(false);
      closeFace("move");
      goToIndex(te);
    },
    [goToIndex, closeForkMenu, closeFace],
  );

  const onToggleForkMenu = useCallback((te: number, anchorEl: HTMLButtonElement) => {
    lastAnchorRef.current = anchorEl;
    lastForkTeRef.current = te;
    setOpenFace((prev) =>
      prev?.kind === "fork" && prev.te === te ? null : { kind: "fork", te, anchorEl },
    );
  }, []);

  const onSelectFork = useCallback(
    (te: number, forkIndex: number | null) => {
      if (!planFromStart) return;

      const next = resolveForkSelection(planFromStart, te, forkIndex);
      closeForkMenu(true);

      if (next.kind === "goToIndex") goToIndex(next.te);
      else applyCursor(next.cursor);
    },
    [planFromStart, applyCursor, goToIndex, closeForkMenu],
  );

  const handleDeleteFromHere = (te: number) => {
    if (te <= 0) return;

    const r = rows.find((x) => x.te === te);
    if (!r) return;

    const branchIndex = branchIndexFromRow(r);
    onDeleteBranch(te, r.branchForkPointers, branchIndex);
  };

  // 盤の中身が入れ替わったら、開いているサーフェスを全部閉じる。削除の確認は
  // `useBranchDeleteConfirm` が同じ合図で閉じる。
  //
  // 行は `key={r.te}` なので DOM のボタンは再利用され、`anchorEl` も生き残る。
  // 棋譜の差し替えでは `view.hasKifu` が偽になる瞬間も無い（`kifu_loading` は
  // `jkfData` を保持する）ので、**ノートは同じ位置に開いたまま前の棋譜の本文を出し続ける。**
  // 見出しは手数しか出さないので、どのファイルのものかは画面から読めない。
  //
  // `loadedAbsPath` では閉じない。あちらは改名・移動でも動くので、名前を直しただけで
  // 書きかけのノートが閉じる。閉じると `KifuCommentNote` の離脱時の保存が走り、
  // 対象の手がもう外れているぶん失敗の断りも出ないまま本文が消える。
  useEffect(() => {
    setOpenFace(null);
  }, [state.boardSeq]);

  // 行の操作のサーフェスは自分の押下を止める（`KifuMoveActions` の `stopPropagation`）ので、
  // document まで届いた押下は全部、サーフェスの外側の押下
  useEffect(() => {
    if (!openMoveMenu) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
      if (!isUnmodified(e) || !isMoveMenuTop()) return;
      e.preventDefault();
      closeMoveMenuAndFocus();
    };

    document.addEventListener("pointerdown", closeMoveMenu);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", closeMoveMenu);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMoveMenu, closeMoveMenu, closeMoveMenuAndFocus, isMoveMenuTop]);

  useEffect(() => {
    if (!openFork) return;

    const onDocPointerDown = (e: PointerEvent) => {
      const path = e.composedPath();
      const menuEl = forkMenuRef.current;
      const anchorEl = openFork.anchorEl;

      if (menuEl && path.includes(menuEl)) return;
      if (anchorEl && path.includes(anchorEl)) return;

      closeForkMenu(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "Escape" || isImeComposing(e)) return;
      if (!isUnmodified(e) || !isTop()) return;
      e.preventDefault();
      closeForkMenu(true);
    };

    document.addEventListener("pointerdown", onDocPointerDown);
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openFork, closeForkMenu, isTop]);

  // tesuu は本文が読む値なので dep に要る。tesuuPointer は "<tesuu>,[...]" 形式で
  // tesuu を含むため、足しても発火は増えない。
  //
  // 逆は成り立たない。同じ手数のまま分岐だけを選び直すと tesuuPointer だけが変わるので、
  // tesuuPointer を「冗長だから」と落とすとその経路で追従が止まる。
  //
  // どの棋譜を読み込んだかも見る。tesuuPointer が一意なのは1つの棋譜の中だけで、
  // どの棋譜でも開始局面は "0,[]" になる。棋譜を切り替えても一覧は unmount されないので、
  // カーソルを動かさずに切り替えると scrollTop だけが前の棋譜の位置に残る。
  //
  // ここで見るのは**盤の中身が入れ替わったか**（`boardSeq`）で、パスでも棋譜そのものでもない。
  // `state.jkf` はコメントの保存でも別オブジェクトになるので、それを見ると入力中に
  // 一覧がカーソル行へ飛ぶ。パスを見ると、改名で並んでいる行も scrollTop も
  // 変わらないのに戻る。同じパスの載り直し（`game.md` の E16 のあとの復帰）では
  // 中身が入れ替わっているので、そこは戻して正しい。
  useEffect(() => {
    revealRow(currentTesuu, false);
  }, [state.boardSeq, state.cursor?.tesuuPointer, currentTesuu, revealRow]);

  // 一覧の高さが変わっても（ウィンドウの大きさ、ドックの仕切り）、手を動かしていないので上の追従は走らない。
  // 縮んだ一覧の下へいまの手の行が外れたまま残るので、外れていれば見せ直す
  const revealCurrentIfHidden = useEffectEvent(() => revealHiddenRow(currentTesuu));
  const hasList = kifu != null;
  useEffect(() => {
    const list = listRef.current;
    if (!hasList || !list) return;
    let lastHeight = list.clientHeight;
    const observer = new ResizeObserver(() => {
      if (list.clientHeight === lastHeight) return;
      lastHeight = list.clientHeight;
      revealCurrentIfHidden();
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasList]);

  // Tab で来たとき、輪の出るいまの手の行が一覧の外にあれば見せる
  const handleKeyUp = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") revealHiddenRow(currentTesuu);
  };

  // メニューキーと Shift+F10 は、フォーカスのある一覧で受け、いまの手の行で開く。`contextmenu` は待たない。
  // macOS の Tauri は Shift+F10 で、Playwright の WebKit はどちらのキーでも起こさない
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !opensRowMenu(e) || state.isLoading) return;

    const rowEl = e.currentTarget.querySelector(`#${kifuRowId(currentTesuu)}`);
    if (!rowEl) return;

    e.preventDefault();
    toggleMoveMenu(currentTesuu, rowEl.getBoundingClientRect());
  };

  if (!kifu) {
    return (
      <div className="kifu">
        <div className="kifu__empty">棋譜ファイルを選択してください</div>
      </div>
    );
  }

  return (
    <div className="kifu">
      <div className="kifu__status">
        <span className="kifu__statusText">
          手数 <strong>{currentTesuu}</strong>/{totalMoves}
        </span>
      </div>

      <KifuMoveActions
        open={!!openMoveMenu}
        busy={state.isLoading}
        te={openMoveMenu?.te ?? 0}
        anchorRect={openMoveMenu?.anchorRect ?? null}
        onClose={closeMoveMenu}
        onTabOut={closeMoveMenuAndFocus}
        onDeleteFromHere={handleDeleteFromHere}
      />

      <KifuCommentNote
        open={!!openComment}
        cursor={openComment?.cursor ?? null}
        boardSeq={openComment?.boardSeq ?? null}
        anchorEl={openComment && rowOf(openComment.anchorEl)}
        onClose={closeCommentNote}
      />

      {pendingDelete && (
        <ConfirmDialog
          title={`${pendingDelete.query.te}手目の${pendingDelete.label}を削除しますか？`}
          subtitle={describeDelete(pendingDelete)}
          error={pendingDelete.error}
          isLoading={isDeleting}
          onConfirm={() => void confirmDelete()}
          onCancel={cancelDelete}
        />
      )}

      <div
        className="kifu__list"
        ref={listRef}
        {...kifuListMarker}
        role="grid"
        aria-label="棋譜"
        // フォーカスは一覧が持ち、行には渡さない。行に渡すと、いまの手と別の行に残れる
        tabIndex={0}
        aria-activedescendant={kifuRowId(currentTesuu)}
        onFocus={settleFocus}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onScroll={clearPointedRow}
        onPointerLeave={clearPointedRow}
      >
        {rows.map((r) => {
          const isForkOpen = openFork?.te === r.te;
          // 先に openComment を見て短絡させる。閉じている間は行ごとの
          // カーソル組み立て（JSON.stringify を含む）を走らせない。
          const isCommentOpen =
            openComment != null &&
            cursorKey(openComment.cursor) ===
              cursorKey(descendTo(planFromStart, r.te, r.selectedForkIndex));
          const forkAnchorEl = isForkOpen ? openFork?.anchorEl : null;

          return (
            <KifuMoveCard
              key={r.te}
              row={r}
              isActive={r.te === currentTesuu}
              busy={state.isLoading}
              isForkMenuOpen={isForkOpen}
              isCommentOpen={isCommentOpen}
              openForkAnchorEl={forkAnchorEl}
              forkMenuRef={forkMenuRef}
              onClickRow={onClickRow}
              onToggleForkMenu={onToggleForkMenu}
              onSelectFork={onSelectFork}
              onRequestOpenMoveMenu={toggleMoveMenu}
              onRequestCloseForkMenu={closeForkMenuAndFocus}
              onOpenComment={onOpenComment}
              onSwapBranch={onSwapBranch}
              onDeleteBranch={onDeleteBranch}
            />
          );
        })}
      </div>
    </div>
  );
}
