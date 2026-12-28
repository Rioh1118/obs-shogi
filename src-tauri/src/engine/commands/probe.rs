//! エンジンの情報を取得する Tauri コマンド。

use crate::engine::analysis::start::analysis_fixed_values;
use crate::engine::probe::ProbeRequest;
use crate::engine::state::AppState;
use crate::engine::types::{ProbeOutcome, StartFailure};

/// エンジンを起動して、エンジンの情報を取得して、終了させる。
///
/// 戻り値の `reserved` は、検討の起動で、アプリが値を決定するオプションの名前である。`token` は、呼び出しの
/// たびに大きくする番号で、処理済みの番号以下の呼び出しは `cancelled` の失敗になる。
#[tauri::command]
pub async fn probe_engine(
    state: tauri::State<'_, AppState>,
    engine_path: String,
    token: ProbeRequest,
) -> Result<ProbeOutcome, StartFailure> {
    state
        .prober
        .probe(&engine_path, token, &analysis_fixed_values())
        .await
}
