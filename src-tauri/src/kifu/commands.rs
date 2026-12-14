//! 棋譜を各形式の本文にする・正規化するコマンドの入口。

use oxshogi::Jkf;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::{command, AppHandle, Runtime};

use crate::kifu::convert::{convert_jkf_to_string_internal, write_kifu_file_internal};
use crate::kifu::export::normalized;
use crate::workspace::guard::validate_under_root;
use ::fs::path::writes_into_kifu_file;

/// `write_kifu_to_file` が webview から受ける要求。`format` は `kif` / `ki2` / `csa` / `jkf`（`json` も同じ）
#[derive(Serialize, Deserialize)]
pub struct WriteKifuRequest {
    pub jkf: Jkf,
    pub file_path: String,
    pub format: String,
}

/// `write_kifu_to_file` の結果。失敗しても `Err` にせず、`success` と `error` で返す。
///
/// 書いた棋譜は返さない。画面は送った棋譜を持っているので、返すと1手ごとの往復が倍になる
#[derive(Serialize, Deserialize)]
pub struct WriteKifuResponse {
    pub success: bool,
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

/// `convert_jkf_to_format` が受ける要求。`format` に書ける名前は [`WriteKifuRequest`] と同じ
#[derive(Serialize, Deserialize)]
pub struct ConvertKifuRequest {
    pub jkf: Jkf,
    pub format: String,
}

/// `convert_jkf_to_format` と `normalize_jkf` の結果。`normalize_jkf` は `content` を返さない
#[derive(serde::Serialize, serde::Deserialize)]
pub struct ConvertKifuResponse {
    pub success: bool,
    pub content: Option<String>,
    pub normalized_jkf: Option<Jkf>,
    pub error: Option<String>,
}

// TODO(#215): この経路は FsError の外にあり、io::Error の生の英文がそのまま画面に出る。
// 整えた save_kifu_file の方は呼び出し元が1つも無い
/// JKF を `format` の形式の本文にし、`file_path` へ書く。正規化しない。
///
/// 棋譜の拡張子でないパスと root の外のパスには書かない。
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

/// JKF を正規化してから `format` の形式の本文にし、本文と正規化した JKF を返す。ファイルには書かない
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

/// JKF を正規化して返す。本文にはしない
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

    /// 保存の応答は成否と理由だけ。棋譜を載せると、1手ごとに送った棋譜と同じ大きさが返ってくる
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

    /// 変換は、作った本文と正規化した JKF の両方を返す。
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

    /// 正規化は、できれば JKF を返し、できなければ正規化の失敗だと名乗る。
    #[test]
    fn normalizing_returns_the_jkf_or_says_it_failed() {
        let normalized = block_on(normalize_jkf(one_move()));
        assert!(normalized.success, "{:?}", normalized.error);
        assert!(normalized.normalized_jkf.is_some(), "JKF を返していない");

        // 駒の無い升から動かす手は、局面を辿れないので正規化できない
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
