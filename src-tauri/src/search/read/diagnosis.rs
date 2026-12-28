//! 棋譜を読み取れなかった理由を、画面に表示する文に変換する処理。ライブラリのエラーの型を隠蔽する。

use std::fmt;

use oxshogi::{InvalidCsaError, InvalidJkfError, InvalidKakinokiError};

use crate::search::message::for_screen;
use crate::search::read::outcome::KifuReadError;

/// 棋譜を読み取れなかった理由。`Display` は英語の文なので、画面に表示する場合は `unreadable_record` で変換する。
#[derive(Debug)]
pub(crate) enum RecordError {
    /// KIF または KI2 の行を読み取れない
    Kakinoki(InvalidKakinokiError),
    /// CSA の行を読み取れない
    Csa(InvalidCsaError),
    /// `viewer_refuses` が検出した。値は、行の番号と行の内容を含む文である
    CsaTheViewerRefuses(String),
    /// JKF の文字コードが UTF-8 ではない
    JkfNotUtf8,
    /// JKF を JSON として読み取れない
    JkfJson(serde_json::Error),
    /// JKF の内容から棋譜を作成できない
    JkfRecord(InvalidJkfError),
    /// 手合割が `OTHER` で、開始局面の盤面がない
    JkfNoBoard,
    /// 追加する内容がなく、読み飛ばした行がある。値は、その最初の行である
    NothingRecognised { line_number: usize, text: String },
    /// CSA についての `NothingRecognised`
    CsaNothingRecognised { line_number: usize, text: String },
    /// どの文字コードでも、誤りなしでデコードできない
    Undecodable,
}

impl RecordError {
    /// 読み取りが失敗した行を示すエラーの場合に `true` を返す。行を読み飛ばしただけの場合は `false` を返す。
    pub(crate) fn names_a_broken_line(&self) -> bool {
        matches!(self, Self::Kakinoki(_) | Self::Csa(_))
    }
}

impl fmt::Display for RecordError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Kakinoki(e) => write!(f, "at line {}: {e}", e.line_number),
            Self::Csa(e) => write!(f, "at line {}: {e}", e.line_number),
            Self::CsaTheViewerRefuses(reason) => f.write_str(reason),
            Self::JkfNotUtf8 => f.write_str("not UTF-8"),
            Self::JkfJson(e) => e.fmt(f),
            Self::JkfRecord(e) => e.fmt(f),
            Self::JkfNoBoard => f.write_str("initial: preset OTHER has no board"),
            Self::NothingRecognised { line_number, text } => {
                write!(f, "at line {line_number}: no line could be read: {text}")
            }
            Self::CsaNothingRecognised { line_number, text } => {
                write!(
                    f,
                    "at line {line_number}: no CSA statement could be read: {text}"
                )
            }
            Self::Undecodable => f.write_str("decode error"),
        }
    }
}

/// 読み取れない理由と、利用者が次に実行する操作を示す文を返す。
///
/// 操作の説明を先に、エラーの引用を後に配置する。`parse_failed` が文を上限の長さで切り取るためである。
pub(crate) fn unreadable_record(e: RecordError) -> String {
    let by_reader = for_screen(&e);
    match e {
        RecordError::JkfNotUtf8 => {
            "UTF-8 として読めませんでした。Shift_JIS で保存されている可能性があります。\
             UTF-8 で保存し直してください"
                .to_owned()
        }
        RecordError::Csa(_)
        | RecordError::CsaTheViewerRefuses(_)
        | RecordError::CsaNothingRecognised { .. } => format!(
            "CSA として読めません。V2.2 のヘッダと手番行（+ か -）があるか\
             確認してください（{by_reader}）"
        ),
        RecordError::JkfJson(_) => format!(
            "JKF（JSON）として壊れています。元のアプリで書き出し直してください\
             （{by_reader}）"
        ),
        RecordError::Kakinoki(_) | RecordError::NothingRecognised { .. } => format!(
            "棋譜として読めない行があります。その行を直すか、\
             拡張子が中身と合っているか確認してください:\n{by_reader}"
        ),
        RecordError::Undecodable => format!(
            "文字として読めませんでした。棋譜ではないファイルに棋譜の拡張子が\
             付いていないか確認してください（{by_reader}）"
        ),
        RecordError::JkfRecord(_) | RecordError::JkfNoBoard => format!(
            "書かれている手が局面に合いません。手合割の名前がこのアプリの知っている\
             ものか、その手数のところで指し手が書き写せているか確認してください\
             （{by_reader}）"
        ),
    }
}

/// `e` を画面に表示する文に変換して、局面が検索の結果に含まれないことを示す文を追加する。
///
/// 追加する文は、長さの上限で切り取られない。
pub(crate) fn parse_failed(e: impl std::fmt::Display) -> KifuReadError {
    KifuReadError::ParseFailed(for_screen(&e).followed_by("。このファイルの局面は検索に出ません"))
}

/// ファイルを開けない場合のエラーを作成する。
pub(crate) fn cannot_open(e: std::io::Error) -> KifuReadError {
    parse_failed(cannot_open_reason(&e))
}

/// ファイルを開けない理由を、画面に表示する文で返す。OS のエラーの文は含まない。
pub(crate) fn cannot_open_reason(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::PermissionDenied => {
            "ファイルを開く権限がありません。権限を確認するか、この場所を索引から除外してください"
                .to_owned()
        }
        std::io::ErrorKind::NotFound => "索引を作成している間にファイルが無くなりました".to_owned(),
        _ => {
            "ファイルを読めませんでした。ディスクやネットワークの接続を確認してください".to_owned()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_open_failure_message_carries_internal_words() {
        use std::io::ErrorKind;
        for kind in [
            ErrorKind::PermissionDenied,
            ErrorKind::NotFound,
            ErrorKind::Other,
        ] {
            let m = cannot_open_reason(&std::io::Error::new(kind, "os error 13"));
            for internal in ["os error", "ErrorKind", "Err", "read_dir"] {
                assert!(
                    !m.contains(internal),
                    "内部の識別子が画面に出る（{internal}）: {m}"
                );
            }
            assert!(!m.is_empty(), "文言が無い（{kind:?}）");
        }
        for kind in [ErrorKind::PermissionDenied, ErrorKind::Other] {
            let m = cannot_open_reason(&std::io::Error::new(kind, "os error 13"));
            assert!(m.contains("ください"), "次に何をすればよいかが無い: {m}");
        }
    }
}
