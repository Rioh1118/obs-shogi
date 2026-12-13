use serde::Serialize;
use std::io;

/// ファイルの操作が断られた理由。
///
/// webview は snake_case の綴りで受け、利用者に見せる文と tier をこれで引く。
/// 綴りは線の名前なので、変種の名前を変えると TS の `FsErrorCode` と食い違う
#[derive(serde::Serialize, Debug, Clone)]
#[serde(rename_all = "snake_case")]
pub enum FsErrorCode {
    AlreadyExists,
    NotFound,
    /// 名前が空。何を直せばよいかが code から決まるように、原因ごとに分けてある
    InvalidNameEmpty,
    /// `.` と `..`
    InvalidNameReserved,
    /// `/` と `\`
    InvalidNameSeparator,
    /// 制御文字。NUL は OS によっては別のパスに化け、ほかも Windows では名前に使えない
    InvalidNameControl,
    /// Windows で名前に使えない文字（`:` `*` `?` `"` `<` `>` `|`）
    InvalidNameCharacter,
    /// その場所を扱えない。入るのは次のとき。
    ///
    /// - root の外（`validate_under_root`）
    /// - 親や名前を解決できない（`mv.rs`、`fs::path` の `canonicalize_for_compare`）
    /// - 設定そのものを読めない（`load_root_dir`）
    /// - AI ルートが空か、無いか、フォルダでない（`create_ai_profile_dirs`）
    ///
    /// ワークスペースの中のパスが「無い」ときは `NotFound` に載せる。ここへ載せると
    /// tier が `danger` になり、「再読み込み」の操作が画面から消える。
    /// ツリーが古いだけなのに、追いつく手が無くなる
    InvalidPath,
    /// ファイルとディレクトリの取り違え。`is_file()` / `is_dir()` の判定にだけ使う
    InvalidType,
    InvalidExtension,
    /// 改名で拡張子を変えようとした。`InvalidExtension` に載せると、`.csa` のような
    /// 対応している拡張子まで「対応していない」と表示される
    ExtensionChanged,
    InvalidDestination,
    /// 名前が UTF-8 でなく、画面へ渡したパスが置き換え文字に化けている。
    /// `NotFound` に載せると「ほかで移動または削除された」と出て、読み直しても直らない
    UnreadableName,
    /// ワークスペースそのものを消そうとした。中身ごと消えて取り消せないので、
    /// UI の判定に頼らずここで止める
    RootNotDeletable,
    /// 棋譜を保存する形へ直せなかった。正規化と直列化の失敗をここへ載せる。
    /// InvalidType に載せると「ファイルとフォルダを取り違えています」と表示される
    KifuConversionFailed,
    /// 棋譜を読めなかった。Rust が返すのは、どの文字コードでも復号できなかったときだけ
    /// （`workspace::record` の `read_text_portable`）。
    /// TS 側は tsshogi が断ったときに同じ code を自分で作る
    KifuParseFailed,
    PermissionDenied,
    Io,
    Unknown,
}

/// webview へ返すファイル操作の失敗。
///
/// 欄の綴り（camelCase）は TS の `FsError` が読む線の名前。`path` は失敗に関わるパス、
/// `existing_path` は行き先にすでにあったもの（`ensure_not_exists` が載せる）
#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FsError {
    pub code: FsErrorCode,
    pub message: String,
    pub path: Option<String>,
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

    /// 変種から作られる名前。**網羅 match なので、変種を増やすとここが
    /// コンパイルエラーになる。** 増やしたら下の一覧にも並べること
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

    /// TS 側は `FsErrorCode` を文字列で受ける。ここがずれると `asFsError` の
    /// `isFsErrorCode` を通らず、全部 `unknown` に落ちて path も message も消える。
    ///
    /// 名前の一覧そのものは `src/__tests__/fsErrorCodes.test.ts` が
    /// TS の union と突き合わせる。ここが見るのは **serde が実際に出す文字列が
    /// 変種名の snake_case と同じか**（向こうはそれを前提に名前を作っている）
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

    /// 欄の綴りは TS の `FsError` が読む。`existingPath` がずれると、
    /// 衝突の対話（`ConflictMeta`）が衝突した相手を出せず、`path` へ落ちる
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

    /// OS の失敗のうち、利用者のすることが違う3つは code を分ける。
    /// ほかは `io` に丸め、OS の文を `message` に残す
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
