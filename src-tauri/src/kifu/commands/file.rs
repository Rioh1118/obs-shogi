//! 棋譜を保存する Tauri コマンド。失敗を `Err` ではなく、応答の `success` と `error` で返す。

use oxshogi::Jkf;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::{command, AppHandle, Runtime};

use crate::kifu::convert::write_kifu_file_internal;
use crate::workspace::guard::validate_under_root;
use ::fs::path::writes_into_kifu_file;

/// `write_kifu_to_file` の引数。
#[derive(Serialize, Deserialize, ts_rs::TS)]
pub struct WriteKifuRequest {
    #[ts(type = "unknown")]
    pub jkf: Jkf,
    pub file_path: String,
    /// `kif`、`ki2`、`csa`、`jkf`、`json` のどれか。大文字と小文字を区別しない。`json` は `jkf` と同じである。
    pub format: String,
}

/// `write_kifu_to_file` の結果。
#[derive(Serialize, Deserialize, ts_rs::TS)]
pub struct WriteKifuResponse {
    pub success: bool,
    /// 失敗の理由。日本語の文と、OS のエラーなどの英語の文がある。成功した場合は `None` になる。
    #[ts(optional = nullable)]
    pub error: Option<String>,
}

impl WriteKifuResponse {
    fn written() -> Self {
        Self {
            success: true,
            error: None,
        }
    }

    fn failed(error: String) -> Self {
        Self {
            success: false,
            error: Some(error),
        }
    }
}

// TODO(#1091): 保存の失敗を `FsError` で返す。現在は、OS のエラーの英語の文を、そのまま画面に渡している。
/// 棋譜を `format` の形式に変換して、`file_path` のファイルを置き換える。棋譜を正規化しない。
///
/// `file_path` が棋譜の拡張子ではない場合と、ワークスペースの外である場合は、書き込まないで失敗を返す。
/// シンボリックリンクの場合は、リンク先も棋譜の拡張子である必要がある。ワークスペースが未設定の場合は、
/// 範囲を検査しない。
#[command]
pub async fn write_kifu_to_file<R: Runtime>(
    app: AppHandle<R>,
    request: WriteKifuRequest,
) -> WriteKifuResponse {
    let jkf = request.jkf;
    let target = Path::new(&request.file_path);

    if !writes_into_kifu_file(target) {
        return WriteKifuResponse::failed("棋譜ファイルではありません".to_string());
    }
    if let Err(e) = validate_under_root(&app, target) {
        return WriteKifuResponse::failed(e.message);
    }

    match write_kifu_file_internal(&jkf, &request.file_path, &request.format) {
        Ok(_) => WriteKifuResponse::written(),
        Err(error) => WriteKifuResponse::failed(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_write_response_carries_only_the_outcome() {
        let keys = |response: WriteKifuResponse| {
            let json = serde_json::to_value(response).expect("JSON にできる");
            let mut keys: Vec<String> = json
                .as_object()
                .expect("オブジェクト")
                .keys()
                .cloned()
                .collect();
            keys.sort();
            keys
        };
        assert_eq!(keys(WriteKifuResponse::written()), ["error", "success"]);
        assert_eq!(
            keys(WriteKifuResponse::failed("x".into())),
            ["error", "success"]
        );
    }
}
