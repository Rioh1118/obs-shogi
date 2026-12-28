//! Windows の WebView2 のブラウザのキー（F5、Ctrl+R、Ctrl+P など）を無効にする処理。WebView2 の設定を、
//! Tauri を経由しないで変更する方法を隠蔽する。
//!
//! WebView2 は、ブラウザのキーを、ページに渡す前に処理する。無効にしても、
//! 移動と文字の編集のキーは動作する（`ICoreWebView2Settings3` の `put_AreBrowserAcceleratorKeysEnabled`）。
//! <https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2settings3>
//!
//! Tauri 2.13 では、ウィンドウの設定 `browserAcceleratorKeys` でも無効にできる。
//! <https://github.com/tauri-apps/tauri/pull/16397>

use tauri::{Manager, Runtime};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
use windows_core::Interface;

/// 全部のウィンドウで、WebView2 のブラウザのキーを無効にする。
///
/// 失敗した場合は、エラーを返さないで、`error` のログに出力する。
pub fn disable<R: Runtime, M: Manager<R>>(manager: &M) {
    for (label, window) in manager.webview_windows() {
        let result = window.with_webview(move |webview| {
            // SAFETY: `controller()` は、有効な WebView2 のコントローラーを返す。このクロージャは、
            // WebView2 を作成したスレッドで実行される。
            // COM の getter と setter だけを呼び出して、ポインターを使用しない。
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
