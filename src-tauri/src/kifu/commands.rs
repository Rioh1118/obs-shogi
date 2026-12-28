//! 棋譜の変換と保存の Tauri コマンド。失敗を `Err` ではなく、応答の `success` と `error` で返す。

use oxshogi::Jkf;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::{command, AppHandle, Runtime};

use crate::kifu::convert::{convert_jkf_to_string_internal, write_kifu_file_internal};
use crate::kifu::export::normalized;
use crate::workspace::guard::validate_under_root;
use ::fs::path::writes_into_kifu_file;

/// `write_kifu_to_file` の引数。
#[derive(Serialize, Deserialize)]
pub struct WriteKifuRequest {
    pub jkf: Jkf,
    pub file_path: String,
    /// `kif`、`ki2`、`csa`、`jkf`、`json` のどれか。大文字と小文字を区別しない。`json` は `jkf` と同じである。
    pub format: String,
}

/// `write_kifu_to_file` の結果。
#[derive(Serialize, Deserialize)]
pub struct WriteKifuResponse {
    pub success: bool,
    /// 失敗の理由。日本語の文と、OS のエラーなどの英語の文がある。成功した場合は `None` になる。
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

/// `convert_jkf_to_format` の引数。`format` に指定できる値は [`WriteKifuRequest`] と同じである。
#[derive(Serialize, Deserialize)]
pub struct ConvertKifuRequest {
    pub jkf: Jkf,
    pub format: String,
}

/// `convert_jkf_to_format` と `normalize_jkf` の結果。
#[derive(serde::Serialize, serde::Deserialize)]
pub struct ConvertKifuResponse {
    pub success: bool,
    /// 変換した文字列。`normalize_jkf` の場合と、失敗した場合は `None` になる。
    pub content: Option<String>,
    pub normalized_jkf: Option<Jkf>,
    pub error: Option<String>,
}

// TODO(#215): 保存の失敗を `FsError` で返す。現在は、OS のエラーの英語の文を、そのまま画面に渡している。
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

/// 棋譜を正規化してから、`format` の形式の文字列に変換する。文字列と、正規化した棋譜を返す。
/// ファイルに書き込まない。
#[command]
pub async fn convert_jkf_to_format(request: ConvertKifuRequest) -> ConvertKifuResponse {
    let mut jkf = request.jkf;

    match convert_jkf_to_string_internal(&mut jkf, &request.format) {
        Ok(content) => ConvertKifuResponse {
            success: true,
            content: Some(content),
            normalized_jkf: Some(jkf),
            error: None,
        },
        Err(error) => ConvertKifuResponse {
            success: false,
            content: None,
            normalized_jkf: None,
            error: Some(error.to_string()),
        },
    }
}

/// 棋譜を正規化して返す。
#[command]
pub async fn normalize_jkf(jkf: Jkf) -> ConvertKifuResponse {
    match normalized(&jkf) {
        Ok(jkf) => ConvertKifuResponse {
            success: true,
            content: None,
            normalized_jkf: Some(jkf),
            error: None,
        },
        Err(error) => ConvertKifuResponse {
            success: false,
            content: None,
            normalized_jkf: None,
            error: Some(format!("正規化エラー: {error}")),
        },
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
    use oxshogi::JkfPlaceFormat;
    use tauri::async_runtime::block_on;
    use test_support::kifu::one_move_kif;

    fn one_move() -> Jkf {
        oxshogi::export_jkf(
            &oxshogi::import_kif(&one_move_kif("平手"))
                .expect("題材の KIF が読めること")
                .record,
        )
    }

    #[test]
    fn conversion_returns_the_text_and_the_jkf() {
        let response = block_on(convert_jkf_to_format(ConvertKifuRequest {
            jkf: one_move(),
            format: "kif".to_string(),
        }));

        assert!(response.success, "{:?}", response.error);
        assert!(
            response.content.is_some_and(|text| text.contains("手合割")),
            "作った本文を返していない"
        );
        assert!(response.normalized_jkf.is_some(), "JKF を返していない");
    }

    #[test]
    fn normalizing_returns_the_jkf_or_says_it_failed() {
        let normalized = block_on(normalize_jkf(one_move()));
        assert!(normalized.success, "{:?}", normalized.error);
        assert!(normalized.normalized_jkf.is_some(), "JKF を返していない");

        let mut broken = one_move();
        let mv = broken.moves[1]
            .recorded_move
            .as_mut()
            .expect("指し手が無い");
        mv.from = Some(JkfPlaceFormat { x: 5, y: 5 });

        let failed = block_on(normalize_jkf(broken));
        assert!(!failed.success, "正規化できない手を通した");
        assert!(
            failed
                .error
                .as_deref()
                .is_some_and(|e| e.starts_with("正規化エラー")),
            "{:?}",
            failed.error
        );
    }
}
