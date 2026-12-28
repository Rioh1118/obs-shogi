//! ファイルの操作の失敗を、フロントエンドに返す形式。

use serde::Serialize;
use std::io;

/// 失敗の種類。フロントエンドは、この値から画面の文を決定する。
#[derive(serde::Serialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum FsErrorCode {
    AlreadyExists,
    NotFound,
    InvalidNameEmpty,
    /// 名前が `.` または `..` である。
    InvalidNameReserved,
    /// 名前が `/` または `\` を含む。または、1つのパスの要素ではない（例: Windows の `C:x`）。
    InvalidNameSeparator,
    InvalidNameControl,
    /// 名前が、Windows で使用できない文字を含む。
    InvalidNameCharacter,
    /// ワークスペースの外のパスか、解決できないパスである。設定を読み取れない場合も使用する。
    InvalidPath,
    /// ファイルを指定する引数がフォルダであるか、フォルダを指定する引数がファイルである。
    InvalidType,
    InvalidExtension,
    /// 名前の変更で、棋譜の拡張子が変わる。
    ExtensionChanged,
    InvalidDestination,
    /// UTF-8 ではない名前を、置換文字で表したパスである。元のファイルを特定できない。
    UnreadableName,
    RootNotDeletable,
    KifuConversionFailed,
    /// 棋譜の文字コードをデコードできないか、JKF を JSON として構文解析できない。
    KifuParseFailed,
    PermissionDenied,
    Io,
    Unknown,
}

/// ファイルの操作の失敗。
///
/// `message` はログのための文で、OS またはライブラリのエラーの文を含む。画面の文は `code` から決定する。
#[derive(Serialize, Debug, Clone, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct FsError {
    pub code: FsErrorCode,
    pub message: String,
    /// 失敗したパス。
    #[ts(optional = nullable)]
    pub path: Option<String>,
    /// `AlreadyExists` の場合の、同じ名前の既存の項目のパス。
    #[ts(optional = nullable)]
    pub existing_path: Option<String>,
}

impl FsError {
    pub fn new(code: FsErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            path: None,
            existing_path: None,
        }
    }

    pub fn with_path(mut self, path: impl Into<String>) -> Self {
        self.path = Some(path.into());
        self
    }

    pub fn with_existing_path(mut self, path: impl Into<String>) -> Self {
        self.existing_path = Some(path.into());
        self
    }
}

impl From<io::Error> for FsError {
    fn from(value: io::Error) -> Self {
        let code = match value.kind() {
            io::ErrorKind::AlreadyExists => FsErrorCode::AlreadyExists,
            io::ErrorKind::NotFound => FsErrorCode::NotFound,
            io::ErrorKind::PermissionDenied => FsErrorCode::PermissionDenied,
            _ => FsErrorCode::Io,
        };

        FsError::new(code, value.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn serialized_name(code: &FsErrorCode) -> &'static str {
        match code {
            FsErrorCode::AlreadyExists => "already_exists",
            FsErrorCode::NotFound => "not_found",
            FsErrorCode::InvalidNameEmpty => "invalid_name_empty",
            FsErrorCode::InvalidNameReserved => "invalid_name_reserved",
            FsErrorCode::InvalidNameSeparator => "invalid_name_separator",
            FsErrorCode::InvalidNameControl => "invalid_name_control",
            FsErrorCode::InvalidNameCharacter => "invalid_name_character",
            FsErrorCode::InvalidPath => "invalid_path",
            FsErrorCode::InvalidType => "invalid_type",
            FsErrorCode::InvalidExtension => "invalid_extension",
            FsErrorCode::ExtensionChanged => "extension_changed",
            FsErrorCode::InvalidDestination => "invalid_destination",
            FsErrorCode::UnreadableName => "unreadable_name",
            FsErrorCode::RootNotDeletable => "root_not_deletable",
            FsErrorCode::KifuConversionFailed => "kifu_conversion_failed",
            FsErrorCode::KifuParseFailed => "kifu_parse_failed",
            FsErrorCode::PermissionDenied => "permission_denied",
            FsErrorCode::Io => "io",
            FsErrorCode::Unknown => "unknown",
        }
    }

    #[test]
    fn serde_emits_snake_case_variant_names() {
        let all = [
            FsErrorCode::AlreadyExists,
            FsErrorCode::NotFound,
            FsErrorCode::InvalidNameEmpty,
            FsErrorCode::InvalidNameReserved,
            FsErrorCode::InvalidNameSeparator,
            FsErrorCode::InvalidNameControl,
            FsErrorCode::InvalidNameCharacter,
            FsErrorCode::InvalidPath,
            FsErrorCode::InvalidType,
            FsErrorCode::InvalidExtension,
            FsErrorCode::ExtensionChanged,
            FsErrorCode::InvalidDestination,
            FsErrorCode::UnreadableName,
            FsErrorCode::RootNotDeletable,
            FsErrorCode::KifuConversionFailed,
            FsErrorCode::KifuParseFailed,
            FsErrorCode::PermissionDenied,
            FsErrorCode::Io,
            FsErrorCode::Unknown,
        ];

        for code in &all {
            let expected = format!("\"{}\"", serialized_name(code));
            assert_eq!(serde_json::to_string(code).unwrap(), expected);
        }
    }

    #[test]
    fn serde_emits_the_field_names_the_webview_reads() {
        let error = FsError::new(FsErrorCode::AlreadyExists, "exists")
            .with_path("/r/a.kif")
            .with_existing_path("/r/b.kif");

        let json = serde_json::to_value(&error).unwrap();
        assert_eq!(json["code"], "already_exists");
        assert_eq!(json["message"], "exists");
        assert_eq!(json["path"], "/r/a.kif");
        assert_eq!(json["existingPath"], "/r/b.kif");
    }

    #[test]
    fn io_errors_keep_the_kinds_the_screen_tells_apart() {
        let code_of = |kind: io::ErrorKind| FsError::from(io::Error::new(kind, "os says")).code;

        assert!(matches!(
            code_of(io::ErrorKind::AlreadyExists),
            FsErrorCode::AlreadyExists
        ));
        assert!(matches!(
            code_of(io::ErrorKind::NotFound),
            FsErrorCode::NotFound
        ));
        assert!(matches!(
            code_of(io::ErrorKind::PermissionDenied),
            FsErrorCode::PermissionDenied
        ));
        assert!(matches!(code_of(io::ErrorKind::Other), FsErrorCode::Io));

        let error = FsError::from(io::Error::other("os says"));
        assert_eq!(error.message, "os says");
        assert_eq!(error.path, None);
        assert_eq!(error.existing_path, None);
    }
}
