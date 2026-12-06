import { BrowserRouter } from "react-router";
// リセットと基準文字サイズ。App.scss より前に読む。
// どちらも部品の import より前に置く。最後へ移すと、出力の CSS で部品の規則より後ろへ動く
import "./styles/global.scss";
import "./App.scss";
import { BootstrapProviders } from "./providers/BootstrapProviders";
import { KeybindingsFileBridge } from "./providers/bridges/KeybindingsFileBridge";
import AppRouter from "./routing/AppRouter";
import UpdaterScreen from "@/features/updater/ui/UpdaterScreen";
import { UpdaterProvider } from "@/entities/updater";
import { AppErrorBoundary, BOUNDARY_LABELS } from "@/shared/ui/AppErrorBoundary";
import { RETRY_LABEL } from "@/shared/ui/error-fallback/ErrorFallbackBody";
import { FloatingErrorFallback } from "@/shared/ui/error-fallback/FloatingErrorFallback";
import { RootErrorFallback } from "./RootErrorFallback";

function App() {
  return (
    <div className="app-root">
      {/*
        更新の状態機械は両方の境界を包む。下の帯と、設定の「更新」の欄が
        同じ1つを読む。分けて持たせると、飛ばす版と最後に確認できた時刻を
        2箇所が別々に書いて片方が潰れる。

        `RequireRootDir` の外に置く理由は、下の帯と同じ（そちらのコメント）。

        **境界で包まない。** 包むと、落ちた側が `useUpdater` を呼べなくなって
        下の帯ごと道連れになる。`UpdaterProvider` は reducer も購読も持たず、
        非同期は全て `catch` で閉じてあるので、描画で投げる経路が無い。
      */}
      <UpdaterProvider>
        {/*
        本体の最後の境界。これを抜けた例外は root ごと unmount する。ウィンドウ枠も自前なので、
        残るのは閉じるボタンもドラッグ領域も無いウィンドウになる。だから fallback は
        ウィンドウ枠を自前で持つ `RootErrorFallback` にする。

        これより上に置かないのは、`UpdaterScreen` を巻き込むため。`main.tsx` で `<App />` を
        包むこともできる（`RootErrorFallback` は `position: fixed` なのでコンテナも要らない）。
        そうすると本体の事故で更新の導線まで unmount され、下の境界を分けた理由が消える。

        例外を受けるのはいちばん内側の境界。どこに何枚あるか、どこまでウィンドウ枠が残るかは
        `docs/spec/screens/app-layout.md` の「失敗の見せ方」が持つ。**ここに写さない。**
        2箇所に置くと片方だけ直る。
      */}
        <AppErrorBoundary
          label={BOUNDARY_LABELS.root}
          fallback={(view) => (
            <RootErrorFallback
              {...view}
              hint={`「${RETRY_LABEL}」で戻らない場合は、ウィンドウを閉じて開き直してください。保存していない入力は失われます。`}
            />
          )}
        >
          <BootstrapProviders>
            {/* 読むのは `AppRouter`（起動の画面から）。知らせには通知の置き場だけが要る */}
            <KeybindingsFileBridge />
            <BrowserRouter>
              <AppRouter />
            </BrowserRouter>
          </BootstrapProviders>
        </AppErrorBoundary>

        {/*
        更新の知らせはルートの外に置き、上の境界の外にも置く。ルートの中を unmount するのは
        `RequireRootDir` で、設定が読めないときとワークスペースが無いときに `/` へ飛ばす。
        その内側に置くと、**その状態を直す版が、その状態のせいで届かない。**
        境界を分けるのも同じ理由で、provider が落ちて上の fallback が出ているときこそ、
        修正版を受け取る導線が要る。

        逆向きも分ける理由になる。ここが落ちても、本体を上の境界の fallback へ落とさない。

        帯が要る context は上の `UpdaterProvider` だけなので、外に置いても何も失わない。
      */}
        <AppErrorBoundary
          label={BOUNDARY_LABELS.updater}
          fallback={(view) => (
            <FloatingErrorFallback {...view} hint="更新は次の起動時にもう一度知らせます。" />
          )}
        >
          <UpdaterScreen />
        </AppErrorBoundary>
      </UpdaterProvider>
    </div>
  );
}

export default App;
