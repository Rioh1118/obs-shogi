//! Windows の WebView2 が持つブラウザのキーを止める。正本は `docs/spec/features/keybindings.md` の判断 K13。
//!
//! WebView2 はブラウザのキー（F5 と Ctrl+R の再読み込み、Ctrl+P、Ctrl+F と F3、拡大縮小、開発者ツールなど）を
//! ページより先に処理する。F5 で頁が読み直されると、保存していない入力が消える。
//! 止めても、移動と文字の編集のキー（Home、End、Ctrl+C、Ctrl+V、Ctrl+Z など）は WebView2 に残る。
//!
//! WebView2 の `ICoreWebView2Settings3` を直接呼ぶ。Tauri 2.13 から、ウィンドウの設定でも止められる
//! （https://github.com/tauri-apps/tauri/pull/16397）。設定へ移すかは `docs/IDEAS.md` に置いてある。
//! macOS と Linux では組まない（WKWebView と WebKitGTK はブラウザのキーを持たない）。

use tauri::{Manager, Runtime};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
use windows_core::Interface;

/// アプリのすべての WebView でブラウザのキーを止める。止められなかったら `error` のログに残し、起動は続ける
pub fn disable<R: Runtime, M: Manager<R>>(manager: &M) {
    for (label, window) in manager.webview_windows() {
        let result = window.with_webview(move |webview| {
            // SAFETY: `controller()` は生きている WebView2 のコントローラを返し、このクロージャは
            // WebView2 を作ったスレッドで呼ばれる。呼ぶのは COM の getter と setter だけで、ポインタは扱わない
            let applied = unsafe {
                webview
                    .controller()
                    .CoreWebView2()
                    .and_then(|core| core.Settings())
                    .and_then(|settings| settings.cast::<ICoreWebView2Settings3>())
                    .and_then(|settings| settings.SetAreBrowserAcceleratorKeysEnabled(false))
            };
            if let Err(error) = applied {
                log::error!("WebView2 のブラウザのキーを止められなかった: {error}");
            }
        });
        if let Err(error) = result {
            log::error!("ウィンドウ {label} の WebView2 に届かなかった: {error}");
        }
    }
}
