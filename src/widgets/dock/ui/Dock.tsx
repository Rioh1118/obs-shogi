import { useMemo, type ComponentType, type KeyboardEvent } from "react";
import { useURLParams, type DockViewType } from "@/shared/lib/router/useURLParams";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { ErrorFallbackBody, RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import { useAppConfig } from "@/entities/app-config";
import { dockViewLabel, resolveDockTabs, resolveDockView } from "@/entities/dock";
import type { DockViewBindings } from "@/widgets/dock/model/bindings";
import { isUnmodified } from "@/shared/lib/keyEvent";
import "@/widgets/dock/ui/Dock.scss";

/**
 * ドック。タブのコンテナで、中身は知らない。
 *
 * ビューを1つ足すときに触る場所は `docs/spec/screens/app-layout.md` の「ドック」の表が持つ。
 * `AppLayout.tsx` も、このファイルも動かない。
 *
 * - どのタブを出すかは設定（`AppConfig.dock_tabs`）
 * - どのタブを見ているかは URL（`dock=`）。リロードで戻る
 * - 選んだタブは設定にも書き込む（起動時に「前回のもの」を開くため）
 * - どのタブでも出す操作（`actions`）は、タブの行の右端に、ビューの境界の外で出す
 *
 * 画面の形は `docs/spec/screens/app-layout.md`、遷移は `docs/state-transitions/dock-tabs.md`。
 */
function Dock({ views, actions: Actions }: { views: DockViewBindings; actions: ComponentType }) {
  const { params, updateParams } = useURLParams();
  const { config, setDisplayConfig } = useAppConfig();

  const tabs = useMemo(
    () => resolveDockTabs(config?.dock_tabs, config?.dock_tabs_known),
    [config?.dock_tabs, config?.dock_tabs_known],
  );

  const active = resolveDockView(tabs, {
    fromUrl: params.dock,
    startupTab: config?.dock_startup_tab,
    lastTab: config?.dock_last_tab,
  });

  const binding = views[active];
  const { Body, Controls, Meta } = binding;

  /**
   * タブ列の中を矢印で移す。`role="tablist"` を名乗る以上、これが要る。
   *
   * 名乗った役が期待する操作を持たないと、支援技術は「1 / 3」と読み上げるのに
   * 矢印が効かない。選んでいないタブを Tab の順から外す（roving tabindex）のも同じ理由。
   */
  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isUnmodified(event)) return;
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    // 移る先が無いなら受けない。受けると、棋譜を動かす矢印（`useKifuNavigationKeys`）まで消える
    if (step === 0 || tabs.length < 2) return;

    event.preventDefault();
    // 端で止めずに回す。タブは並びであって、端に意味は無い
    const next = tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length];
    selectTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`#dock-tab-${next}`)?.focus();
  };

  const selectTab = (key: DockViewType) => {
    // 同じタブを押しただけなら設定へ書きに行かない。書くと `config` が別物になり、
    // `useAppConfig` を購読している側（ツリーのルートに居る `FileTreeRootGate` を含む）が押すたびに描き直される
    if (key === active) return;

    // タブの移動は履歴に積まない。積むと、戻るボタンが局面やモーダルの移動ではなく
    // タブの往復を巻き戻す
    updateParams({ dock: key }, { replace: true });

    // 設定への書き込みに失敗しても、いま見ているビューは URL が決める。外れるのは次の起動で
    // 「前回のもの」を開いたときの行き先だけ
    void setDisplayConfig({ dock_last_tab: key }); // async-result-ignored: 出す場所が無く、失敗しても表示は動かない
  };

  return (
    <section className="dock">
      {/* タブ列はドックのもの。**ビューの境界の外**に置くので、ビューが落ちても残る */}
      <div className="dock__tabs" role="tablist" aria-label="ドック" onKeyDown={handleTabKeyDown}>
        {tabs.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`dock-tab-${key}`}
            aria-selected={key === active}
            aria-controls="dock-panel"
            tabIndex={key === active ? 0 : -1}
            className={`dock__tab ${key === active ? "dock__tab--active" : ""}`}
            // マウスで押したタブにフォーカスを残さない。残すと、続けて押した矢印が棋譜でなくタブを動かす
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => selectTab(key)}
          >
            {dockViewLabel(key)}
          </button>
        ))}
      </div>

      {/*
        **操作列も境界の中に入れる。** 外に出すと、操作列が描画で落ちた回に
        ここの境界が受けず、1つ外（作業画面）まで unmount される —— ヘッダもサイドバーも
        盤も棋譜一覧も消える。壊れたビューの操作列だけが残っても押す先が無いので、
        unmount する範囲としてもこちらが正しい。
      */}
      <AppErrorBoundary
        label={binding.boundary}
        // タブ列は残るので、落ちたビューから別のビューへ移れる。移れば鍵が動いてフォールバックが解ける
        resetKeys={[active]}
        fallback={(view) => (
          <div className="dock__body">
            <ErrorFallbackBody {...view} hint={binding.fallbackHint} />
          </div>
        )}
      >
        {Controls && <Controls />}
        <div
          className="dock__body"
          role="tabpanel"
          id="dock-panel"
          aria-labelledby={`dock-tab-${active}`}
        >
          <Body />
        </div>
        {Meta && (
          <div className="dock__meta">
            <Meta />
          </div>
        )}
      </AppErrorBoundary>

      {/*
        **どのタブでも出す操作は、ビューの境界の外に自分の境界を持つ。** ビューの中に置くと、
        ビューが落ちた回に一緒に消え、別のタブへ移るまで検討も止められない。
        境界を持たずに置くと、ここが落ちた回に作業画面ごと unmount される
      */}
      <AppErrorBoundary
        label={BOUNDARY_LABELS.dockActions}
        // タブの行は記号1つぶんの高さしか無く、本文の箱が入らない。浮かせて出す
        fallback={(view) => (
          <FloatingErrorFallback {...view} hint={`「${RETRY_LABEL}」を押すと描き直します。`} />
        )}
      >
        <div className="dock__actions">
          <span className="dock__divider" aria-hidden="true" />
          <Actions />
        </div>
      </AppErrorBoundary>
    </section>
  );
}

export default Dock;
